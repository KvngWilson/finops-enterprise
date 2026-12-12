import mongoose from "mongoose";
import { client, db } from "../db.js";

const { Schema } = mongoose;
const options = {
  versionKey: false,
  strict: "throw",
  autoIndex: false,
  autoCreate: false,
  minimize: false,
};
const configSchema = new Schema(
  {
    _id: String,
    serviceName: { type: String, required: true },
    baseUrl: { type: String, required: true },
    timeout: { type: Number, min: 100, max: 30000 },
    authenticationType: { type: String, enum: ["Bearer", "None"] },
    enabled: Boolean,
    updatedBy: Schema.Types.ObjectId,
    updatedByUuid: String,
    updatedAt: Date,
    createdAt: Date,
  },
  options,
);
const logSchema = new Schema(
  {
    integrationId: { type: String, required: true },
    operation: { type: String, required: true },
    transactionId: Schema.Types.ObjectId,
    transactionUuid: String,
    externalReference: String,
    endpoint: String,
    method: String,
    status: { type: String, enum: ["Success", "Failed"], required: true },
    httpStatus: Number,
    responseTime: Number,
    requestData: Schema.Types.Mixed,
    responseData: Schema.Types.Mixed,
    errorMessage: String,
    createdAt: { type: Date, required: true },
  },
  options,
);

// Share the application's connected pool.
let models;
export function integrationModels() {
  if (!models) {
    const connection = mongoose
      .createConnection()
      .setClient(client)
      .useDb(db.databaseName);
    models = {
      Configuration: connection.model(
        "IntegrationConfiguration",
        configSchema,
        "integrationConfigurations",
      ),
      Log: connection.model("IntegrationLog", logSchema, "integrationLogs"),
    };
  }
  return models;
}
