import mongoose from "mongoose";

if (!process.env.MONGO_URI) {
  throw new Error("MONGO_URI is required");
}

await mongoose.connect(process.env.MONGO_URI, {
  autoIndex: false,
  serverSelectionTimeoutMS: 10_000,
  socketTimeoutMS: 45_000,
});

try {
  const customers = mongoose.connection.db.collection("customers");
  await customers.createIndex(
    { professional: 1, phone: 1 },
    {
      name: "professional_phone_active",
      unique: true,
      partialFilterExpression: { phone: { $type: "string" } },
    },
  );
  const indexes = await customers.indexes();
  for (const index of indexes) {
    if (index.name !== "professional_phone_active" &&
        index.unique && !index.partialFilterExpression &&
        Object.keys(index.key).length === 2 &&
        index.key.professional === 1 && index.key.phone === 1) {
      await customers.dropIndex(index.name);
      console.log(`Dropped legacy index ${index.name}`);
    }
  }
  console.log("Customer phone index migration complete");
} finally {
  await mongoose.disconnect();
}
