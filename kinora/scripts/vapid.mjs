// Prints a key pair for browser push notifications.
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const pub = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url')
const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey)
console.log(`vapidPublicKey for deployment.json (public):\n${pub}\n\nVAPID_PRIVATE_KEY secret (keep private):\n${d}`)
