import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'streamx'
import { startDav } from '../src/lib/webdav.js'

const data = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyz')

// Minimal stand-in for a Hyperdrive read stream: same streamx base class,
// same { start, end } options.
function fakeDrive () {
  return {
    writable: false,
    async stat (key) {
      if (key === 'file.txt' || key === '/file.txt') return { size: data.length }
      return null
    },
    async get (key) {
      if (key === 'file.txt' || key === '/file.txt') return data
      throw new Error('not found')
    },
    createReadStream (key, { start = 0, end = data.length - 1 } = {}) {
      const rs = new Readable()
      const slice = data.subarray(start, end + 1)
      process.nextTick(() => {
        rs.push(slice)
        rs.push(null)
      })
      return rs
    }
  }
}

test('multi-range GET writes every part and ends the response once', async () => {
  const { server, close } = await startDav(fakeDrive(), { port: 0 })
  try {
    const { port } = server.address()
    const res = await fetch(`http://127.0.0.1:${port}/dav/file.txt`, {
      headers: { Range: 'bytes=0-4,10-14' },
      signal: AbortSignal.timeout(3000)
    })
    const body = await res.text()
    assert.equal(res.status, 206)
    assert.match(res.headers.get('content-type'), /^multipart\/byteranges; boundary=/)
    assert.match(body, /01234/)
    assert.match(body, /abcde/)
    assert.match(body, /--\r?\n?$/)
  } finally {
    server.closeAllConnections()
    await close()
  }
})
