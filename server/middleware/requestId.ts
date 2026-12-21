export default defineEventHandler((event) => {
  const incoming = getRequestHeader(event, 'x-request-id')?.trim()
  const cfRay = getRequestHeader(event, 'cf-ray')?.trim()
  const requestId = incoming || cfRay || crypto.randomUUID()
  event.context.requestId = requestId
  setResponseHeader(event, 'X-Request-ID', requestId)
})
