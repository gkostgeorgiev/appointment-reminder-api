import { Schema, model, Types, Document } from "mongoose";

export interface ICustomer extends Document {
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string;
  deletedAt?: Date;
  professional: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const customerSchema = new Schema<ICustomer>(
  {
    firstName: {
      type: String,
      required: function () { return !this.deletedAt; },
      trim: true,
    },
    lastName: {
      type: String,
      required: function () { return !this.deletedAt; },
      trim: true,
    },
    phone: {
      type: String,
      required: function () { return !this.deletedAt; },
      trim: true,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
    },
    deletedAt: {
      type: Date,
    },
    professional: {
      type: Schema.Types.ObjectId,
      ref: "Professional",
      required: true,
    },
  },
  { timestamps: true },
);

customerSchema.index(
  { professional: 1, phone: 1 },
  { unique: true, name: "professional_phone_active", partialFilterExpression: { phone: { $type: "string" } } },
);

export const Customer = model<ICustomer>("Customer", customerSchema);
