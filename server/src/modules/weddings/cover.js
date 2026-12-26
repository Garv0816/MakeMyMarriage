import { change } from './common.js'

// Cover uploads use the same reservation and verification path as photos.
export async function setCover(db, weddingId, objectKey, session) {
  await db
    .collection('settings')
    .updateOne({ _id: weddingId }, change({ coverKey: objectKey }), { session })
}
