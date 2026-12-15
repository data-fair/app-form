<template>
  <v-app :class="{ 'bg-transparent': embedded }">
    <v-main>
      <v-container
        class="pa-2"
        data-iframe-height
      >
        <v-empty-state
          v-if="!dataset"
          :icon="mdiDatabaseOff"
          :title="t('incompleteTitle')"
          :text="t('incompleteText')"
        />
        <suspense v-else>
          <df-form :key="dataset.href" />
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
en:
  incompleteTitle: Incomplete configuration
  incompleteText: Please select a dataset in the application configuration.
fr:
  incompleteTitle: Configuration incomplète
  incompleteText: Veuillez sélectionner un jeu de données dans la configuration de l'application.
</i18n>

<script setup lang="ts">
import { defineAsyncComponent, nextTick, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import DfUiNotif from '@data-fair/lib-vuetify/ui-notif.vue'
import { mdiDatabaseOff } from '@mdi/js'
import { useConfig } from '@/composables/config.ts'
import { useConfigSync } from '@/composables/config-sync.ts'

const { t } = useI18n()
const { dataset } = useConfig()
useConfigSync()

// embedded, the app lets its host paint the background
const embedded = window.self !== window.top

// unblocks the capture service, the form does it itself once rendered
watch(dataset, (v) => {
  if (!v) nextTick(() => window.triggerCapture?.())
}, { immediate: true })

const DfForm = defineAsyncComponent(() => import('@/components/form.vue'))
</script>
