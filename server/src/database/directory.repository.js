import { Types } from 'mongoose'

export function findWedding(master, id) {
  return master.collection('weddings').findOne(
    { _id: new Types.ObjectId(id), deletedAt: null },
    { projection: { dbName: 1 } }
  )
}
