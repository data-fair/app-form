<template>
  <div>
    <div
      v-if="schemaLoading"
      class="d-flex justify-center align-center py-16"
    >
      <v-progress-circular
        :size="60"
        :width="5"
        color="primary"
        indeterminate
      />
    </div>
    <v-alert
      v-else-if="submitted"
      :text="config.submitMessage || t('submitted')"
      type="success"
      class="my-4"
    />
    <df-application-error
      v-else-if="schemaError?.status === 404"
      kind="datasetNotFound"
    />
    <df-layout-fetch-error
      v-else-if="schemaError"
      :error="schemaError"
    >
      <template #actions>
        <v-btn
          color="primary"
          variant="flat"
          @click="refreshSchema"
        >
          {{ t('retry') }}
        </v-btn>
      </template>
    </df-layout-fetch-error>
    <!-- the key is on the form: vjsf never unregisters its validator from a form that outlives it -->
    <v-form
      v-else-if="schema"
      ref="formRef"
      :key="schemaKey"
      @submit.prevent="onSubmit"
    >
      <v-defaults-provider :defaults="fieldDefaults">
        <vjsf
          v-model="data"
          :schema="schema"
          :options="options"
          @update:state="(state: { applyDebouncedInput: () => void }) => statefulLayout = state"
        />
      </v-defaults-provider>
      <v-alert
        v-if="tokenError"
        :text="t('tokenError')"
        type="error"
        variant="outlined"
        class="mt-4"
      >
        <template #append>
          <v-btn
            variant="text"
            @click="renewToken"
          >
            {{ t('retry') }}
          </v-btn>
        </template>
      </v-alert>
      <!-- mousedown.prevent: the field keeps the focus until the click. Its blur would apply the
           pending input and remove its error message, the button would move up under the pointer
           and the click would be lost. onSubmit applies the pending input itself. -->
      <div class="d-flex justify-center mt-4">
        <v-btn
          :loading="submitting || (accessKey !== null && !tokenReady && !tokenError)"
          :disabled="submitting || (accessKey !== null && !tokenReady)"
          type="submit"
          color="primary"
          variant="elevated"
          @mousedown.prevent
        >
          {{ t('submit') }}
        </v-btn>
      </div>
    </v-form>
  </div>
</template>

<i18n lang="yaml">
en:
  submit: Send
  submitted: Thank you, your answer has been recorded!
  submitError: Error while sending the answer
  tokenError: The answer could not be prepared for sending.
  retry: Try again
  hiddenError: A field that is hidden or in another section contains an error.
  image: Image
  attachment: Attached document
  otherFields: Other fields
  requiredField: The field "{field}" is required.
  requiredFields: "Required fields: {fields}."
fr:
  submit: Envoyer
  submitted: Merci, votre réponse a bien été enregistrée !
  submitError: Erreur lors de l'envoi de la réponse
  tokenError: L'envoi de la réponse n'a pas pu être préparé.
  retry: Réessayer
  hiddenError: Un champ masqué ou placé dans une autre section contient une erreur.
  image: Image
  attachment: Document numérique attaché
  otherFields: Autres champs
  requiredField: Le champ « {field} » est obligatoire.
  requiredFields: "Les champs obligatoires sont : {fields}."
</i18n>

<script setup lang="ts">
import type { ConditionalField, VJSFSchema } from '@/types.ts'
import type { VForm } from 'vuetify/components'
import { computed, defineAsyncComponent, nextTick, ref, shallowRef, watch } from 'vue'
import Vjsf from '@koumoul/vjsf'
import { v2compat } from '@koumoul/vjsf/compat/v2'
import { ofetch } from 'ofetch'
import { useI18n } from 'vue-i18n'
import DfApplicationError from '@data-fair/lib-vuetify/application-error.vue'
import { useFetch } from '@data-fair/lib-vue/fetch.js'
import { useUiNotif } from '@data-fair/lib-vue/ui-notif.js'
import { useAsyncAction } from '@data-fair/lib-vue/async-action.js'
import { useConfig } from '@/composables/config.ts'
import { useAnonymousToken } from '@/composables/anonymous-token.ts'
import { useSession } from '@data-fair/lib-vue/session.js'
import { buildSchema } from '@/utils/build-schema.ts'
import { missingRequiredConditionalFields } from '@/utils/conditional-fields.ts'

// only fetched on error, for its illustrations
const DfLayoutFetchError = defineAsyncComponent(() => import('@data-fair/lib-vuetify/layout-fetch-error.vue'))

const { t } = useI18n()
const { config, dataset, accessKey } = useConfig()
const session = useSession()
const { sendUiNotif } = useUiNotif()
const { token, tokenReady, tokenError, reset: resetToken, renew: renewToken } = useAnonymousToken('lines')

const datasetUrl = computed(() => dataset.value?.href ?? '')
const schemaUrl = computed(() => `${datasetUrl.value}/safe-schema?mimeType=application%2Fschema%2Bjson`)

// the error is rendered in place of the form
const { data: rawV2Schema, loading: schemaLoading, error: schemaError, refresh: refreshSchema } = useFetch<unknown>(schemaUrl, { notifError: false })

const baseSchema = ref<VJSFSchema | null>(null)
const schema = ref<VJSFSchema | null>(null)
const attachmentKey = ref<string | null>(null)
const requiredKeys = ref<string[]>([])
const conditionalFields = ref<ConditionalField[]>([])
const titles = ref<Record<string, string>>({})
const schemaKey = ref(0)

function rebuildSchema () {
  if (!baseSchema.value) return
  const built = buildSchema(baseSchema.value, {
    layout: config.value.layout,
    groups: config.value.groups,
    attachmentsAsImage: dataset.value?.attachmentsAsImage,
    conditionalFields: config.value.conditionalFields,
    labels: { image: t('image'), attachment: t('attachment'), otherFields: t('otherFields') }
  })
  attachmentKey.value = built.attachmentKey
  requiredKeys.value = built.requiredKeys
  conditionalFields.value = built.conditionalFields
  titles.value = built.titles
  schema.value = built.schema
  schemaKey.value++
}

watch(rawV2Schema, (v) => {
  if (!v) return
  baseSchema.value = v2compat(v) as VJSFSchema
  rebuildSchema()
}, { immediate: true })

// Unblocks the capture service as soon as the form is actually rendered
// (otherwise each capture waits for the full df:capture-delay).
// Still image capture (no animation): the form has no animated rendering,
// and a gif mode would require defining window.animateCaptureFrame.
watch(schema, (v) => {
  if (!v) return
  nextTick(() => window.triggerCapture?.())
}, { immediate: true })

watch(schemaError, (e) => {
  if (!e) return
  nextTick(() => window.triggerCapture?.())
})

watch([
  () => config.value.layout,
  () => config.value.groups,
  () => config.value.conditionalFields,
  () => dataset.value?.attachmentsAsImage
], () => {
  rebuildSchema()
})

const options = computed(() => ({
  density: config.value.density,
  titleDepth: 3,
  locale: session.lang.value,
  removeAdditional: true
}))

const data = ref<Record<string, unknown>>({})
const formRef = ref<VForm | null>(null)
// the json-layout state, only used to apply a debounced input before validating
const statefulLayout = shallowRef<{ applyDebouncedInput: () => void } | null>(null)
const submitted = ref(false)

async function buildFormData () {
  const formData = new FormData()
  const dataValue = data.value
  const { __file } = dataValue

  const schemaKeys = new Set<string>(
    Object.keys(baseSchema.value?.properties ?? {}).filter(key => !key.startsWith('_') && key !== attachmentKey.value)
  )
  const dataBody: Record<string, unknown> = {}
  for (const key of schemaKeys) {
    dataBody[key] = key in dataValue ? dataValue[key] : null
  }

  formData.append('_body', JSON.stringify(dataBody))
  if (__file) formData.append('attachment', __file as Blob)

  return {
    url: `${datasetUrl.value}/lines`,
    params: {
      method: 'POST',
      body: formData,
      headers: { 'Content-Disposition': 'form-data' }
    } as { method: string; body: FormData; headers: Record<string, string> }
  }
}

const { execute: submit, loading: submitting } = useAsyncAction(
  async () => {
    const { url, params } = await buildFormData()
    if (accessKey.value) {
      params.headers['x-anonymousToken'] = token.value!
    }
    try {
      await ofetch(url, params)
    } catch (e) {
      // data-fair accepts one write per minute and per token: a new attempt needs a new token
      if (accessKey.value) renewToken()
      throw e
    }
    submitted.value = true
    if (accessKey.value) resetToken()
  },
  { error: t('submitError') }
)

// the button stays enabled on an invalid form, as in the portals contact form: a disabled
// button tells nothing about what is missing and cannot be reached with the keyboard
async function onSubmit () {
  // a text input reaches the data 300 ms after the last keystroke (debounceInputMs): without this,
  // typing the last field and clicking at once validates the previous value and sends nothing
  statefulLayout.value?.applyDebouncedInput()
  // vjsf emits the applied input on the next tick
  await nextTick()
  const result = await formRef.value?.validate()
  // a conditional field is outside vjsf's required list (it must not block the form while hidden):
  // its requirement is checked here, on the same debounced data
  const missing = missingRequiredConditionalFields(conditionalFields.value, data.value, requiredKeys.value)
  if (result?.valid && !missing.length) {
    submit()
    return
  }
  // validate() reveals the errors of every field: focus the first one, which also scrolls to it
  await nextTick()
  const errorInputs: HTMLElement[] = Array.from(formRef.value?.$el.querySelectorAll('.v-input--error input, .v-input--error textarea') ?? [])
  const firstError = errorInputs.find(input => input.checkVisibility())
  firstError?.focus()
  if (missing.length) {
    const missingTitles = missing.map(key => titles.value[key] ?? key)
    sendUiNotif({
      type: 'error',
      msg: missingTitles.length === 1
        ? t('requiredField', { field: missingTitles[0] })
        : t('requiredFields', { fields: missingTitles.join(', ') })
    })
  } else if (!firstError) {
    sendUiNotif({ type: 'error', msg: t('hiddenError') })
  }
}

// only the inputs: as a global default the variant also reaches the alerts and expansion panels of vjsf,
// which do not know the values of the fields (filled, solo...)
const fieldDefaults = computed(() => {
  const field = { variant: config.value.variant }
  return {
    VAutocomplete: field,
    VColorInput: field,
    VCombobox: field,
    VFileInput: field,
    VNumberInput: field,
    VSelect: field,
    VTextField: field,
    VTextarea: field
  }
})
</script>
