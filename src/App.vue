<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import DfUiNotif from '@data-fair/lib-vuetify/ui-notif.vue'
import { mdiDatabaseOff } from '@mdi/js'
import { useConfig } from '@/composables/config'
import { useConfigSync } from '@/composables/config-sync'
import { useFormConfig } from '@/composables/form-config'
import ConfigActions from '@/components/config-actions.vue'

const { t } = useI18n()
const { dataset } = useConfig()
useConfigSync()

const {
  draft,
  canCreate,
  canApply,
  canWriteDataset,
  pending,
  deleted,
  unsupported,
  provisioning,
  applying,
  importing,
  configError,
  pendingImport,
  deletionDialog,
  datasetCount,
  schemaRevision,
  createDataset,
  applyChanges,
  confirmImport,
  cancelImport,
  doApply,
  restoreDeleted,
  cancelDelete
} = useFormConfig(t)

// embedded, the app lets its host paint the background
const embedded = window.self !== window.top

const DfForm = defineAsyncComponent(() => import('@/components/form.vue'))
</script>

<template>
  <v-app :class="{ 'bg-transparent': embedded }">
    <v-main>
      <v-container
        class="pa-2"
        data-iframe-height
      >
        <config-actions
          v-if="draft"
          :can-create="canCreate"
          :can-apply="canApply"
          :can-write-dataset="canWriteDataset"
          :dataset="dataset"
          :pending="pending"
          :deleted="deleted"
          :unsupported="unsupported"
          :provisioning="provisioning"
          :applying="applying"
          :importing="importing"
          :config-error="configError"
          :pending-import="pendingImport"
          :deletion-dialog="deletionDialog"
          :dataset-count="datasetCount"
          @create="createDataset"
          @apply="applyChanges"
          @import="confirmImport"
          @cancel-import="cancelImport"
          @delete="doApply"
          @restore="restoreDeleted"
          @cancel-delete="cancelDelete"
        />
        <v-empty-state
          v-if="!dataset"
          :icon="mdiDatabaseOff"
          :title="t('incompleteTitle')"
          :text="t('incompleteText')"
        />
        <suspense v-else>
          <df-form
            :key="dataset.href"
            :schema-revision="schemaRevision"
          />
          <template #fallback>
            <div class="d-flex justify-center align-center py-16">
              <v-progress-circular
                :size="60"
                :width="5"
                color="primary"
                indeterminate
              />
            </div>
          </template>
        </suspense>
      </v-container>
    </v-main>
    <DfUiNotif />
  </v-app>
</template>

<i18n lang="yaml">
fr:
  incompleteTitle: Aucun jeu de données
  incompleteText: Créez le jeu de données du formulaire ou sélectionnez-en un dans la configuration.
  cleanCutError: "Configuration 1.0 : créez un nouveau jeu de données."
  missingDataset: Créez ou sélectionnez un jeu de données.
  pendingImportError: Importez le schéma du jeu de données sélectionné ou annulez le changement.
  missingFields: Ajoutez au moins un champ.
  missingGroupTitle: Chaque groupe doit avoir un titre.
  duplicateGroup: "Le groupe « {title} » est en double."
  missingFieldTitle: Chaque champ doit avoir un libellé.
  missingFieldKey: "Identifiant technique manquant : enregistrez la configuration."
  duplicateFieldKey: Deux champs ont le même identifiant technique.
  immutableType: "Le type du champ « {field} » ne peut pas être changé. Créez un nouveau champ."
  missingChoices: "Le champ « {field} » doit avoir au moins un choix."
  missingChoiceValue: "Un choix du champ « {field} » n'a pas de valeur."
  duplicateChoiceValue: "La valeur « {value} » est en double dans le champ « {field} »."
  multipleAttachments: Un seul champ pièce jointe est autorisé.
  readOnlyDataset: Vous n'avez pas les droits d'écriture sur ce jeu de données.
  pendingChanges: Des modifications ne sont pas appliquées au jeu de données.
  datasetImported: Schéma du jeu de données importé.
  datasetCreated: Jeu de données créé.
  datasetUpdated: Jeu de données mis à jour.
  createError: Impossible de créer le jeu de données. Vérifiez vos droits sur l'organisation.
  importError: Impossible d'importer le schéma de ce jeu de données.
  applyError: Impossible de mettre à jour le jeu de données. Vérifiez vos droits.
  loadDatasetError: Impossible de charger le schéma du jeu de données.
en:
  incompleteTitle: No dataset
  incompleteText: Create the form dataset or select one in the configuration.
  cleanCutError: "Configuration 1.0: create a new dataset."
  missingDataset: Create or select a dataset.
  pendingImportError: Import the selected dataset schema or cancel the change.
  missingFields: Add at least one field.
  missingGroupTitle: Every group needs a title.
  duplicateGroup: "The group \"{title}\" is duplicated."
  missingFieldTitle: Every field needs a label.
  missingFieldKey: "Missing technical key: save the configuration."
  duplicateFieldKey: Two fields share the same technical key.
  immutableType: "The type of the field \"{field}\" cannot be changed. Create a new field."
  missingChoices: "The field \"{field}\" needs at least one choice."
  missingChoiceValue: "A choice of the field \"{field}\" has no value."
  duplicateChoiceValue: "The value \"{value}\" is duplicated in the field \"{field}\"."
  multipleAttachments: Only one attachment field is allowed.
  readOnlyDataset: You do not have write access to this dataset.
  pendingChanges: Some changes are not applied to the dataset.
  datasetImported: Dataset schema imported.
  datasetCreated: Dataset created.
  datasetUpdated: Dataset updated.
  createError: Could not create the dataset. Check your rights on the organization.
  importError: Could not import the dataset schema.
  applyError: Could not update the dataset. Check your rights.
  loadDatasetError: Could not load the dataset schema.
</i18n>
