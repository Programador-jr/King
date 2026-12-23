const mongoose = require("mongoose");

const RETENTION_DAYS = 90;

const dashboardAuditSchema = new mongoose.Schema({
  userId: { type: String, required: true },
  userTag: { type: String, default: null },
  guildId: { type: String, default: null },
  method: { type: String, required: true },
  route: { type: String, required: true },
  action: { type: String, required: true },
  details: [{
    _id: false,
    field: { type: String, required: true },
    value: { type: String, default: null }
  }],
  // Valores ja formatados e sem segredos (ver dashboard/auditLog.js).
  changes: [{
    _id: false,
    field: { type: String, required: true },
    before: { type: String, default: null },
    after: { type: String, default: null }
  }],
  ip: { type: String, default: null },
  createdAt: { type: Date, default: Date.now }
}, { versionKey: false });

dashboardAuditSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_DAYS * 24 * 60 * 60 });
dashboardAuditSchema.index({ guildId: 1, createdAt: -1 });

module.exports = mongoose.model("DashboardAudit", dashboardAuditSchema, "dashboard_audit");
module.exports.RETENTION_DAYS = RETENTION_DAYS;
