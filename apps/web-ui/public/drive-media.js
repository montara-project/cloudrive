// A media element cannot attach the Authorization header itself. Ask only
// its originating tab for one response on a fresh, private MessagePort.
// Never cache a response, URL mapping, or credential in this worker.
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
// A hard reload bypasses an already active worker until the viewer asks for control.
self.addEventListener('message', (event) => {
  if (event.data === 'claim-drive-media' && event.source?.type === 'window')
    event.waitUntil(self.clients.claim())
})
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/_drive_media/')) return
  event.respondWith(serve(event))
})
async function serve(event) {
  const denied = () => new Response(null, { status: 403 })
  if (!event.clientId || !['audio', 'video'].includes(event.request.destination)) return denied()
  const tab = await self.clients.get(event.clientId)
  if (!tab) return denied()
  const { port1, port2 } = new MessageChannel()
  try {
    return await new Promise((resolve) => {
      const timeout = setTimeout(() => resolve(denied()), 30000)
      port1.onmessage = ({ data }) => {
        clearTimeout(timeout)
        resolve(
          data
            ? new Response(data.stream, { status: data.status, headers: data.headers })
            : denied()
        )
      }
      tab.postMessage(
        { type: 'drive-media', url: event.request.url, range: event.request.headers.get('Range') },
        [port2]
      )
    })
  } finally {
    port1.close()
  }
}
