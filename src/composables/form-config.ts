import type { Field } from '@data-fair/lib-common-types/application/index.js'
import type { AppConfig, DatasetConfig, FieldGroup } from '@/types'
import { computed, onMounted, ref, watch } from 'vue'
import { ofetch } from 'ofetch'
import reactiveSearchParams from '@data-fair/lib-vue/reactive-search-params-global.js'
import { useUiNotif } from '@data-fair/lib-vue/ui-notif.js'
import { useConfig } from './config'
import {
  datasetSchemaFromGroups,
  defaultDatasetTitle,
  deletedFields,
  ensureFieldKeys,
  fieldKeys,
  groupsEqual,
  groupsFromDatasetSchema,
  managedKeysOf,
  normalizeGroups,
  restoreDeletedFields
} from '@/utils/form-config'

interface DatasetSchemaResponse {
  schema?: Field[]
  count?: number
}

interface PendingImport {
  dataset: DatasetConfig
  previousDataset?: DatasetConfig
}

/**
 * App-first configuration of the form: the app creates the dataset, imports a dataset schema
 * into the groups, applies the group edits to the dataset and reports configuration errors.
 * The runtime form still reads the dataset schema: the dataset stays the source of truth.
 */
export function useFormConfig (t: (key: string, named?: Record<string, unknown>) => string) {
  const { config, dataset, accessKey, application } = useConfig()
  const { sendUiNotif } = useUiNotif()

  const draft = reactiveSearchParams.draft === 'true'
  const canWriteConfig = ref(false)
  const importing = ref(false)
  const provisioning = ref(false)
  const applying = ref(false)
  const loadingSchema = ref(false)
  const error = ref<string | null>(null)
  const cleanCut = ref(false)
  const pendingImport = ref<PendingImport | null>(null)
  const deletionDialog = ref(false)
  const appliedSchema = ref<Field[] | null>(null)
  const appliedGroups = ref<FieldGroup[]>([])
  const unsupported = ref<Field[]>([])
  const managedFields = ref<string[]>([])
  const datasetCount = ref<number | undefined>()
  const schemaRevision = ref(0)
  const lastDataset = ref<DatasetConfig | undefined>(dataset.value)

  const groups = computed<FieldGroup[]>(() => Array.isArray(config.value.groups) ? config.value.groups : [])
  const reservedKeys = computed<string[]>(() => (appliedSchema.value ?? []).map(field => field.key))
  const canWriteDataset = computed(() => {
    const permissions = dataset.value?.userPermissions
    return !permissions || permissions.includes('writeDescription')
  })
  const canManage = computed(() => draft && canWriteConfig.value && !accessKey.value)
  const canCreate = computed(() => canManage.value && !dataset.value && !provisioning.value)
  const pending = computed(() => !!appliedSchema.value && !groupsEqual(groups.value, appliedGroups.value))
  const deleted = computed(() => deletedFields(appliedGroups.value, groups.value))

  const validationError = computed<string | null>(() => {
    if (!draft) return null
    if (cleanCut.value) return t('cleanCutError')
    if (!dataset.value) return t('missingDataset')
    if (pendingImport.value) return t('pendingImportError')
    const currentGroups = groups.value
    if (!currentGroups.length || !currentGroups.some(group => group.fields.length)) return t('missingFields')
    const titles = new Set<string>()
    const keys = new Set<string>()
    const appliedByKey = new Map(appliedGroups.value.flatMap(group => group.fields.map(field => [field.key, field] as const)))
    let attachments = 0
    for (const group of currentGroups) {
      if (!group.title) return t('missingGroupTitle')
      if (titles.has(group.title)) return t('duplicateGroup', { title: group.title })
      titles.add(group.title)
      for (const field of group.fields) {
        if (!field.title) return t('missingFieldTitle')
        if (!field.key) return t('missingFieldKey')
        if (keys.has(field.key)) return t('duplicateFieldKey')
        keys.add(field.key)
        const applied = appliedByKey.get(field.key)
        const displayOnlyChange = applied && (
          (applied.type === 'text' && field.type === 'textarea') ||
          (applied.type === 'textarea' && field.type === 'text')
        )
        if (applied && applied.type !== field.type && !displayOnlyChange) {
          return t('immutableType', { field: field.title })
        }
        if (field.type === 'select') {
          if (!field.choices?.length) return t('missingChoices', { field: field.title })
          const values = new Set<string>()
          for (const choice of field.choices) {
            if (!choice.value) return t('missingChoiceValue', { field: field.title })
            if (values.has(choice.value)) return t('duplicateChoiceValue', { value: choice.value, field: field.title })
            values.add(choice.value)
          }
        }
        if (field.type === 'attachment') attachments++
      }
    }
    if (attachments > 1) return t('multipleAttachments')
    if (pending.value && !canWriteDataset.value) return t('readOnlyDataset')
    return null
  })

  const canApply = computed(() => canManage.value && !!dataset.value && canWriteDataset.value && pending.value && !validationError.value && !applying.value)

  const configError = computed<string | null>(() =>
    validationError.value ?? (pending.value ? t('pendingChanges') : null) ?? error.value
  )

  function notifyConfig (field: string, value: unknown) {
    if (window.parent === window) return
    // plain copy: postMessage cannot clone the reactive proxies of the config (DataCloneError)
    window.parent.postMessage(JSON.parse(JSON.stringify({ type: 'set-config', content: { field, value } })), '*')
  }

  function setConfigFields (updates: Partial<AppConfig>) {
    config.value = { ...config.value, ...updates }
    for (const [field, value] of Object.entries(updates)) notifyConfig(field, value)
  }

  async function loadAppliedSchema (ds: DatasetConfig) {
    loadingSchema.value = true
    try {
      const data = await ofetch<DatasetSchemaResponse>(ds.href, { query: { select: 'schema,count' } })
      appliedSchema.value = data.schema ?? []
      const parsed = groupsFromDatasetSchema(appliedSchema.value)
      appliedGroups.value = parsed.groups
      unsupported.value = parsed.unsupported
      managedFields.value = ds.managedFields?.length ? ds.managedFields : managedKeysOf(appliedSchema.value)
      datasetCount.value = data.count
      lastDataset.value = ds
    } catch (e) {
      appliedSchema.value = null
      appliedGroups.value = []
      unsupported.value = []
      managedFields.value = []
      error.value = t('loadDatasetError')
    } finally {
      loadingSchema.value = false
    }
  }

  function applyImportedGroups (
    ds: DatasetConfig,
    schema: Field[],
    parsed: { groups: FieldGroup[], unsupported: Field[] },
    count?: number
  ) {
    const importedGroups = parsed.groups
    ensureFieldKeys(importedGroups, schema.map(field => field.key))
    const managed = managedKeysOf(schema)
    const entry: DatasetConfig = {
      ...ds,
      applicationKeyPermissions: { operations: ['readSafeSchema', 'createLine'] },
      managedFields: managed
    }
    const keys = new Set(fieldKeys(importedGroups))
    const conditionalFields = (config.value.conditionalFields ?? []).filter(condition =>
      condition.field && keys.has(condition.field) && condition.dependsOn.every(key => keys.has(key))
    )
    setConfigFields({
      groups: importedGroups,
      datasets: [entry],
      conditionalFields,
      datasetTitle: ds.title
    })
    appliedSchema.value = schema
    appliedGroups.value = normalizeGroups(importedGroups)
    unsupported.value = parsed.unsupported
    managedFields.value = managed
    datasetCount.value = count
    lastDataset.value = entry
    cleanCut.value = false
    pendingImport.value = null
    schemaRevision.value++
    sendUiNotif({ type: 'success', msg: t('datasetImported') })
  }

  async function importDataset (ds: DatasetConfig, confirmed = false) {
    if (!canManage.value) return
    if (!confirmed && groups.value.some(group => group.fields.length)) {
      pendingImport.value = {
        dataset: ds,
        previousDataset: lastDataset.value ? { ...lastDataset.value } : undefined
      }
      return
    }
    importing.value = true
    error.value = null
    try {
      const data = await ofetch<DatasetSchemaResponse>(ds.href, { query: { select: 'schema,count' } })
      const schema = data.schema ?? []
      applyImportedGroups(ds, schema, groupsFromDatasetSchema(schema), data.count)
    } catch (e) {
      error.value = t('importError')
      sendUiNotif({ type: 'error', msg: error.value, error: e })
    } finally {
      importing.value = false
    }
  }

  function confirmImport () {
    const pendingValue = pendingImport.value
    if (!pendingValue) return
    importDataset(pendingValue.dataset, true).catch(() => {})
  }

  function cancelImport () {
    const previous = pendingImport.value?.previousDataset
    setConfigFields({ datasets: previous ? [previous] : [] })
    lastDataset.value = previous
    pendingImport.value = null
  }

  async function createDataset () {
    if (!canCreate.value) return
    provisioning.value = true
    error.value = null
    try {
      const currentGroups = normalizeGroups(groups.value)
      ensureFieldKeys(currentGroups)
      const schema = datasetSchemaFromGroups(currentGroups, [], [])
      const title = config.value.datasetTitle || defaultDatasetTitle(application.title)
      const created = await ofetch<DatasetConfig>(`${window.APPLICATION.apiUrl}/datasets`, {
        method: 'POST',
        body: {
          title,
          isRest: true,
          schema,
          owner: {
            type: application.owner.type,
            id: application.owner.id,
            ...(application.owner.department ? { department: application.owner.department } : {})
          }
        }
      })
      const entry: DatasetConfig = {
        ...created,
        title: created.title || title,
        applicationKeyPermissions: { operations: ['readSafeSchema', 'createLine'] },
        managedFields: fieldKeys(currentGroups)
      }
      setConfigFields({
        groups: currentGroups,
        datasets: [entry],
        datasetTitle: title
      })
      appliedSchema.value = created.schema ?? schema
      appliedGroups.value = normalizeGroups(currentGroups)
      unsupported.value = []
      managedFields.value = entry.managedFields!
      datasetCount.value = 0
      lastDataset.value = entry
      cleanCut.value = false
      schemaRevision.value++
      sendUiNotif({ type: 'success', msg: t('datasetCreated') })
    } catch (e) {
      error.value = t('createError')
      sendUiNotif({ type: 'error', msg: error.value, error: e })
    } finally {
      provisioning.value = false
    }
  }

  async function doApply () {
    const ds = dataset.value
    if (!ds || !canManage.value || !canWriteDataset.value || applying.value) return
    if (validationError.value) return
    applying.value = true
    error.value = null
    try {
      const fresh = await ofetch<DatasetSchemaResponse>(ds.href, { query: { select: 'schema,count' } })
      const currentSchema = fresh.schema ?? appliedSchema.value ?? []
      const currentManaged = ds.managedFields?.length ? ds.managedFields : managedFields.value
      const currentGroups = normalizeGroups(groups.value)
      ensureFieldKeys(currentGroups, currentSchema.map(field => field.key))
      const schema = datasetSchemaFromGroups(currentGroups, currentSchema, currentManaged)
      const updated = await ofetch<DatasetConfig>(ds.href, { method: 'PATCH', body: { schema } })
      const entry: DatasetConfig = {
        ...ds,
        managedFields: fieldKeys(currentGroups),
        userPermissions: updated.userPermissions ?? ds.userPermissions
      }
      setConfigFields({ groups: currentGroups, datasets: [entry] })
      appliedSchema.value = updated.schema ?? schema
      const parsed = groupsFromDatasetSchema(appliedSchema.value)
      appliedGroups.value = normalizeGroups(currentGroups)
      unsupported.value = parsed.unsupported
      managedFields.value = entry.managedFields!
      datasetCount.value = fresh.count
      lastDataset.value = entry
      schemaRevision.value++
      sendUiNotif({ type: 'success', msg: t('datasetUpdated') })
    } catch (e) {
      error.value = t('applyError')
      sendUiNotif({ type: 'error', msg: error.value, error: e })
    } finally {
      applying.value = false
      deletionDialog.value = false
    }
  }

  function applyChanges () {
    if (!canApply.value) return
    if (deleted.value.length) {
      deletionDialog.value = true
      return
    }
    doApply().catch(() => {})
  }

  function restoreDeleted () {
    setConfigFields({ groups: restoreDeletedFields(appliedGroups.value, groups.value) })
    deletionDialog.value = false
  }

  function cancelDelete () {
    deletionDialog.value = false
  }

  async function initialize () {
    if (!draft || !canWriteConfig.value) return
    if (!Array.isArray(config.value.groups)) {
      if (config.value.datasets?.length) {
        cleanCut.value = true
        setConfigFields({ groups: [], datasets: [] })
        return
      }
      setConfigFields({ groups: [] })
      return
    }
    if (!dataset.value) return
    await loadAppliedSchema(dataset.value)
    if (!groups.value.length && appliedGroups.value.length) {
      applyImportedGroups(
        dataset.value,
        appliedSchema.value ?? [],
        { groups: appliedGroups.value, unsupported: unsupported.value },
        datasetCount.value
      )
      return
    }
    const normalized = normalizeGroups(groups.value)
    if (ensureFieldKeys(normalized, reservedKeys.value)) setConfigFields({ groups: normalized })
  }

  onMounted(async () => {
    if (!draft) return
    try {
      const applicationInfo = await ofetch<{ userPermissions?: string[] }>(application.href)
      canWriteConfig.value = !!applicationInfo.userPermissions?.includes('writeConfig')
    } catch {
      canWriteConfig.value = false
    }
    await initialize()
  })

  // Keys are generated once from the label. An existing dataset key is reserved so a new
  // field can never silently inherit the column (and the responses) of a deleted field.
  watch([groups, reservedKeys], () => {
    if (!canManage.value) return
    const normalized = normalizeGroups(groups.value)
    if (!ensureFieldKeys(normalized, reservedKeys.value)) return
    setConfigFields({ groups: normalized })
  }, { deep: true, immediate: true })

  watch(() => dataset.value?.id, (newId, oldId) => {
    if (!canManage.value) return
    if (provisioning.value || importing.value) return
    const ds = dataset.value
    if (!ds) {
      appliedSchema.value = null
      appliedGroups.value = []
      unsupported.value = []
      managedFields.value = []
      lastDataset.value = undefined
      return
    }
    if (!newId || newId === oldId || newId === lastDataset.value?.id) return
    if (groups.value.some(group => group.fields.length)) {
      pendingImport.value = {
        dataset: ds,
        previousDataset: lastDataset.value ? { ...lastDataset.value } : undefined
      }
    } else {
      importDataset(ds).catch(() => {})
    }
  })

  watch(deleted, (value) => {
    if (!canManage.value || importing.value || provisioning.value || applying.value) return
    if (!value.length) {
      deletionDialog.value = false
      return
    }
    deletionDialog.value = true
  }, { deep: true })

  watch([configError, canWriteConfig], ([message, canWrite]) => {
    if (!draft || !canWrite || !message) return
    ofetch(`${application.href}/error`, { method: 'POST', body: { message } }).catch(() => {
      // 403 (insufficient rights) or network error: never break the app
    })
  }, { immediate: true })

  return {
    draft,
    canWriteConfig,
    canManage,
    canCreate,
    canApply,
    canWriteDataset,
    importing,
    provisioning,
    applying,
    loadingSchema,
    error,
    configError,
    validationError,
    cleanCut,
    pending,
    deleted,
    pendingImport,
    deletionDialog,
    groups,
    appliedGroups,
    unsupported,
    datasetCount,
    schemaRevision,
    createDataset,
    importDataset,
    confirmImport,
    cancelImport,
    applyChanges,
    doApply,
    restoreDeleted,
    cancelDelete
  }
}

export default useFormConfig
