<script setup lang="ts">
import type { Field } from '@data-fair/lib-common-types/application/index.js'
import type { DatasetConfig } from '@/types'
import type { DeletedField } from '@/utils/form-config'
import { mdiAlertCircleOutline, mdiCheck, mdiDatabasePlus } from '@mdi/js'
import { useI18n } from 'vue-i18n'

defineProps<{
  canCreate: boolean
  canApply: boolean
  canWriteDataset: boolean
  dataset?: DatasetConfig
  pending: boolean
  deleted: DeletedField[]
  unsupported: Field[]
  provisioning: boolean
  applying: boolean
  importing: boolean
  configError: string | null
  pendingImport: { dataset: DatasetConfig } | null
  deletionDialog: boolean
  datasetCount?: number
}>()

const emit = defineEmits<{
  create: []
  apply: []
  import: []
  cancelImport: []
  delete: []
  restore: []
  cancelDelete: []
}>()

const { t } = useI18n()
</script>

<template>
  <div class="mb-4">
    <v-alert
      v-if="configError"
      type="error"
      variant="tonal"
      class="mb-2"
      :text="configError"
    />
    <v-alert
      v-if="dataset && !canWriteDataset"
      type="info"
      variant="tonal"
      class="mb-2"
      :text="t('readOnly')"
    />
    <v-alert
      v-if="unsupported.length"
      type="info"
      variant="tonal"
      class="mb-2"
      :text="t('unsupported', { count: unsupported.length })"
    />

    <div class="d-flex flex-wrap align-center ga-2">
      <v-btn
        v-if="canCreate"
        color="primary"
        variant="flat"
        :prepend-icon="mdiDatabasePlus"
        :loading="provisioning"
        @click="emit('create')"
      >
        {{ t('create') }}
      </v-btn>
      <template v-if="dataset && pending">
        <v-chip
          color="warning"
          variant="tonal"
          :prepend-icon="mdiAlertCircleOutline"
        >
          {{ t('pending') }}
        </v-chip>
        <v-btn
          color="primary"
          variant="flat"
          :prepend-icon="mdiCheck"
          :loading="applying"
          :disabled="!canApply"
          @click="emit('apply')"
        >
          {{ t('apply') }}
        </v-btn>
      </template>
      <span
        v-else-if="dataset && !configError"
        class="text-body-medium text-medium-emphasis"
      >
        {{ t('upToDate') }}
      </span>
    </div>

    <v-dialog
      :model-value="!!pendingImport"
      persistent
      max-width="560"
    >
      <v-card
        v-if="pendingImport"
        :title="t('importTitle')"
      >
        <v-card-text>
          {{ t('importText', { title: pendingImport.dataset.title }) }}
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn
            :disabled="importing"
            @click="emit('cancelImport')"
          >
            {{ t('cancel') }}
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            :loading="importing"
            @click="emit('import')"
          >
            {{ t('importConfirm') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog
      :model-value="deletionDialog"
      max-width="640"
      @update:model-value="value => { if (!value) emit('cancelDelete') }"
    >
      <v-card :title="t('deleteTitle')">
        <v-card-text>
          <p class="mb-2">
            {{ t('deleteText') }}
          </p>
          <p
            v-if="datasetCount"
            class="text-warning mb-2"
          >
            {{ t('deleteCount', { count: datasetCount }) }}
          </p>
          <ul>
            <li
              v-for="entry in deleted"
              :key="entry.field.key"
            >
              <span class="text-medium-emphasis">{{ entry.group }} —</span>
              {{ entry.field.title }}
            </li>
          </ul>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn
            :disabled="applying"
            @click="emit('restore')"
          >
            {{ t('keep') }}
          </v-btn>
          <v-btn
            color="error"
            variant="flat"
            :loading="applying"
            @click="emit('delete')"
          >
            {{ t('deleteConfirm') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<i18n lang="yaml">
fr:
  create: Créer le jeu de données
  apply: Appliquer au jeu de données
  pending: Modifications non appliquées
  upToDate: Schéma à jour
  readOnly: "Vous n'avez pas les droits d'écriture sur ce jeu de données : les champs sont en lecture seule."
  unsupported: "{count} champ(s) avancé(s) ne sont pas éditables ici. Modifiez-les dans l'éditeur de structure du jeu de données."
  importTitle: Importer le schéma du jeu de données ?
  importText: "Les groupes et champs actuels seront remplacés par le schéma de « {title} »."
  importConfirm: Importer
  cancel: Annuler
  deleteTitle: Supprimer des colonnes ?
  deleteText: Les champs suivants ne sont plus dans la configuration. Leurs colonnes et leurs réponses seront définitivement supprimées.
  deleteCount: "Le jeu de données contient {count} réponse(s) : les réponses de ces colonnes seront perdues."
  keep: Conserver les colonnes
  deleteConfirm: Supprimer les colonnes
en:
  create: Create the dataset
  apply: Apply to the dataset
  pending: Unapplied changes
  upToDate: Schema up to date
  readOnly: "You do not have write access to this dataset: the fields are read-only."
  unsupported: "{count} advanced field(s) cannot be edited here. Edit them in the dataset structure editor."
  importTitle: Import the dataset schema?
  importText: "The current groups and fields will be replaced by the schema of \"{title}\"."
  importConfirm: Import
  cancel: Cancel
  deleteTitle: Delete columns?
  deleteText: The following fields are no longer in the configuration. Their columns and answers will be permanently deleted.
  deleteCount: "The dataset contains {count} answer(s): the answers of these columns will be lost."
  keep: Keep the columns
  deleteConfirm: Delete the columns
</i18n>
