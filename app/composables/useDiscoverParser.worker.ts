import * as lockfile from '#shared/utils/discovery/lockfile'
import { parseAndPack } from './useDiscoverParser'
import type { DiscoverParseRequest, DiscoverParseResponse } from './useDiscoverParser'

const scope = globalThis as unknown as {
  postMessage: (message: DiscoverParseResponse, transfer: Transferable[]) => void
  addEventListener: (type: 'message', listener: (event: MessageEvent<DiscoverParseRequest>) => void) => void
}

scope.addEventListener('message', async ({ data }) => {
  const response = await parseAndPack(data, lockfile)
  scope.postMessage(response, response.ok ? [response.direct.buffer, response.ecosystems.buffer] : [])
})
