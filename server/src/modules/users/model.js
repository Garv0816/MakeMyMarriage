import mongoose from 'mongoose'
const schema = new mongoose.Schema(
  {
    firebaseUid: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true, maxLength: 100 },
    email: String,
    phone: String,
    emailVerified: Boolean,
    phoneVerified: Boolean,
    status: {
      type: String,
      enum: ['active', 'deleting', 'deleted', 'disabled'],
      default: 'active',
    },
    preferences: { type: Map, of: Boolean },
    profileImageKey: String,
    revision: { type: Number, default: 1 },
    deletionProject: String,
  },
  { timestamps: true, versionKey: false },
)
for (const field of ['phone', 'email']) {
  schema.index(
    { [field]: 1 },
    {
      unique: true,
      partialFilterExpression: { [field]: { $type: 'string' }, [field + 'Verified']: true },
    },
  )
}
export async function users(db) {
  const model = db.models.User || db.model('User', schema, 'users')
  await model.init()
  return model
}
