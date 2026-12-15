/// <reference types="vite/client" />

import type { Application } from '@data-fair/lib-common-types/application/index.js'
import type { FullSiteInfo } from '@data-fair/lib-vue/session.js'

declare global {
  interface Window {
    APPLICATION: Application & {
      apiUrl: string
      owner: Application['owner'] & { name?: string }
    }
    // set by _public.js, read by the session instead of the deprecated fetch
    __PUBLIC_SITE_INFO?: FullSiteInfo
    /** Options read by the v-iframe-compat shim that data-fair injects (df:sync-state). */
    vIframeOptions?: { reactiveParams: unknown }
    /** Injected by the capture service. Resolves to `animate` (true = gif mode). */
    triggerCapture?: (animationSupported?: boolean) => Promise<boolean>
  }
}

export {}
