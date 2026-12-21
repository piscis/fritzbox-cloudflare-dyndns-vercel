import {
  defineEventHandler,
  getQuery,
  getRequestHeader,
  getRequestURL,
  sendRedirect,
  setResponseHeader,
  setResponseStatus,
  toWebRequest,
} from 'h3'
import pkg from '~~/package.json'

Object.assign(globalThis, {
  defineEventHandler,
  getQuery,
  getRequestHeader,
  getRequestURL,
  sendRedirect,
  setResponseHeader,
  setResponseStatus,
  toWebRequest,
  defineNitroPlugin: <T>(fn: T) => fn,
  useRuntimeConfig: () => ({
    allowedZones: '',
    createMissingRecords: false,
    defaultTtl: 1,
    defaultProxied: false,
    zoneCacheTtl: 300,
    recordCacheTtl: 60,
    cfTimeoutMs: 10_000,
    cfMaxRetries: 2,
    docsEnabled: true,
    public: { version: pkg.version },
  }),
})
