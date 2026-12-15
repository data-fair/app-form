import type { AppConfig } from '@/types.ts'
import { onMounted, onUnmounted } from 'vue'
import { useConfig } from './config.ts'
import { setByPath } from '@/utils/set-by-path.ts'

interface SetConfigContent {
  configuration?: Record<string, unknown>
  field?: string
  value?: unknown
}

interface SetConfigMessage {
  type: string
  content?: SetConfigContent
}

export function useConfigSync (): void {
  const { config } = useConfig()

  function onMessage (event: MessageEvent<SetConfigMessage>): void {
    if (event.source !== window.parent) return
    // a third-party page embedding the app must not redirect the answers to its own server
    if (event.origin !== window.location.origin) return
    if (event.data?.type !== 'set-config') return
    const content = event.data.content
    if (!content) return

    if (content.configuration) {
      config.value = content.configuration as AppConfig
    } else if (content.field && 'value' in content) {
      const next = JSON.parse(JSON.stringify(config.value)) as Record<string, unknown>
      setByPath(next, content.field, content.value)
      config.value = next as AppConfig
    } else {
      // data-fair and the dev server send the whole configuration: a merge would keep the removed keys
      config.value = content as AppConfig
    }
  }

  onMounted(() => window.addEventListener('message', onMessage))
  onUnmounted(() => window.removeEventListener('message', onMessage))
}
