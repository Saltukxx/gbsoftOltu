-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('PRESIDENT', 'ADMIN', 'SUPERVISOR', 'OPERATOR', 'MESSENGER', 'DEPO_KULLANICISI');

-- CreateEnum
CREATE TYPE "ShiftSlot" AS ENUM ('MORNING', 'AFTERNOON', 'NIGHT');

-- CreateEnum
CREATE TYPE "ShiftStatus" AS ENUM ('SCHEDULED', 'ACTIVE', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LeaveType" AS ENUM ('VACATION', 'SICK_LEAVE', 'PERSONAL', 'UNPAID', 'MATERNITY_PATERNITY', 'BEREAVEMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "LeaveStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "VehicleType" AS ENUM ('TRUCK', 'CAR', 'MOTORCYCLE', 'HEAVY_MACHINERY', 'AMBULANCE', 'FIRE_TRUCK');

-- CreateEnum
CREATE TYPE "FuelType" AS ENUM ('GASOLINE', 'DIESEL', 'ELECTRIC', 'HYBRID');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('SENT', 'DELIVERED', 'READ', 'FAILED');

-- CreateEnum
CREATE TYPE "TelemetryEventType" AS ENUM ('GPS_UPDATE', 'FUEL_LEVEL', 'ENGINE_START', 'ENGINE_STOP', 'MAINTENANCE_ALERT', 'SPEED_VIOLATION', 'GEO_FENCE_VIOLATION');

-- CreateEnum
CREATE TYPE "MessagePriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "TelemetrySeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'BLOCKED', 'DONE');

-- CreateEnum
CREATE TYPE "TaskPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "WarehouseTransactionType" AS ENUM ('CHECK_IN', 'CHECK_OUT', 'TRANSFER', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "WarehouseItemCategory" AS ENUM ('EQUIPMENT', 'MATERIALS', 'VEHICLES', 'TOOLS', 'SUPPLIES', 'OTHER');

-- CreateEnum
CREATE TYPE "WarehouseItemCondition" AS ENUM ('EXCELLENT', 'GOOD', 'FAIR', 'POOR', 'DAMAGED');

-- CreateEnum
CREATE TYPE "OptimizationAlgorithm" AS ENUM ('NEAREST_NEIGHBOR', 'GENETIC_ALGORITHM', 'ANT_COLONY_OPTIMIZATION', 'HYBRID');

-- CreateEnum
CREATE TYPE "OptimizationPattern" AS ENUM ('NONE', 'SPIRAL', 'GRID', 'BACK_AND_FORTH', 'PERIMETER_FIRST', 'TSP_OPTIMAL');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "tokenVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "employeeNumber" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "skills" JSONB NOT NULL,
    "performanceScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "maxHoursPerWeek" INTEGER NOT NULL DEFAULT 40,
    "availability" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_leaves" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "type" "LeaveType" NOT NULL,
    "status" "LeaveStatus" NOT NULL DEFAULT 'PENDING',
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "notes" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_leaves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shifts" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "day" TIMESTAMP(3) NOT NULL,
    "slot" "ShiftSlot" NOT NULL,
    "status" "ShiftStatus" NOT NULL DEFAULT 'SCHEDULED',
    "efficiencyScore" DOUBLE PRECISION,
    "notes" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_history" (
    "id" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "day" TIMESTAMP(3) NOT NULL,
    "slot" "ShiftSlot" NOT NULL,
    "status" "ShiftStatus" NOT NULL,
    "efficiencyScore" DOUBLE PRECISION,
    "notes" TEXT,
    "action" TEXT NOT NULL,
    "changedBy" TEXT,
    "previousData" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shift_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_constraints" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shift_constraints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" TEXT NOT NULL,
    "plateNumber" TEXT NOT NULL,
    "type" "VehicleType" NOT NULL,
    "model" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "fuelType" "FuelType" NOT NULL,
    "fuelCapacity" DOUBLE PRECISION NOT NULL,
    "assignedOperatorId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastMaintenanceDate" TIMESTAMP(3),
    "nextMaintenanceDate" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_locations" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "speed" DOUBLE PRECISION,
    "heading" DOUBLE PRECISION,
    "altitude" DOUBLE PRECISION,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicle_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_routes" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "distanceKm" DOUBLE PRECISION,
    "fuelUsed" DOUBLE PRECISION,
    "startLat" DOUBLE PRECISION NOT NULL,
    "startLng" DOUBLE PRECISION NOT NULL,
    "endLat" DOUBLE PRECISION,
    "endLng" DOUBLE PRECISION,
    "routePoints" JSONB,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicle_routes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "optimized_routes" (
    "id" TEXT NOT NULL,
    "vehicleRouteId" TEXT,
    "vehicleId" TEXT NOT NULL,
    "algorithm" "OptimizationAlgorithm" NOT NULL,
    "pattern" "OptimizationPattern" NOT NULL DEFAULT 'NONE',
    "algorithmParameters" JSONB,
    "originalDistance" DOUBLE PRECISION,
    "originalTime" DOUBLE PRECISION,
    "originalFuelCost" DOUBLE PRECISION,
    "optimizedDistance" DOUBLE PRECISION NOT NULL,
    "optimizedTime" DOUBLE PRECISION NOT NULL,
    "optimizedFuelCost" DOUBLE PRECISION NOT NULL,
    "distanceSavings" DOUBLE PRECISION,
    "distanceSavingsPercent" DOUBLE PRECISION,
    "timeSavings" DOUBLE PRECISION,
    "timeSavingsPercent" DOUBLE PRECISION,
    "fuelSavings" DOUBLE PRECISION,
    "fuelSavingsPercent" DOUBLE PRECISION,
    "optimizedPath" JSONB NOT NULL,
    "waypoints" JSONB,
    "optimizationTimeMs" INTEGER,
    "numberOfStops" INTEGER NOT NULL,
    "isApplied" BOOLEAN NOT NULL DEFAULT false,
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "optimized_routes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fuel_reports" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "consumptionLiters" DOUBLE PRECISION NOT NULL,
    "predictionLiters" DOUBLE PRECISION,
    "costPerLiter" DOUBLE PRECISION,
    "totalCost" DOUBLE PRECISION,
    "efficiency" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fuel_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telemetry_events" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "type" "TelemetryEventType" NOT NULL,
    "data" JSONB NOT NULL,
    "severity" "TelemetrySeverity",
    "message" TEXT,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telemetry_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "receiverId" TEXT NOT NULL,
    "content" TEXT,
    "audioPath" TEXT,
    "audioAssetId" TEXT,
    "duration" INTEGER,
    "status" "MessageStatus" NOT NULL DEFAULT 'SENT',
    "priority" "MessagePriority" NOT NULL DEFAULT 'NORMAL',
    "transcript" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audio_assets" (
    "id" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "duration" INTEGER,
    "s3Key" TEXT,
    "s3Bucket" TEXT,
    "metadata" JSONB,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "audio_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "details" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" TEXT NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "priority" "TaskPriority" NOT NULL DEFAULT 'NORMAL',
    "status" "TaskStatus" NOT NULL DEFAULT 'OPEN',
    "dueDate" TIMESTAMP(3),
    "assignerId" TEXT NOT NULL,
    "completionNote" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_assignees" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_assignees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_config" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouse_items" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" "WarehouseItemCategory" NOT NULL,
    "sku" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "location" TEXT NOT NULL,
    "condition" "WarehouseItemCondition" NOT NULL DEFAULT 'GOOD',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "warehouse_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouse_transactions" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "type" "WarehouseTransactionType" NOT NULL,
    "userId" TEXT NOT NULL,
    "assignedUserId" TEXT,
    "quantity" INTEGER NOT NULL,
    "previousQuantity" INTEGER NOT NULL,
    "newQuantity" INTEGER NOT NULL,
    "notes" TEXT,
    "transferToLocation" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "warehouse_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "employees_userId_key" ON "employees"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "employees_employeeNumber_key" ON "employees"("employeeNumber");

-- CreateIndex
CREATE INDEX "employees_deletedAt_idx" ON "employees"("deletedAt");

-- CreateIndex
CREATE INDEX "employee_leaves_employeeId_idx" ON "employee_leaves"("employeeId");

-- CreateIndex
CREATE INDEX "employee_leaves_startDate_endDate_idx" ON "employee_leaves"("startDate", "endDate");

-- CreateIndex
CREATE INDEX "employee_leaves_status_idx" ON "employee_leaves"("status");

-- CreateIndex
CREATE INDEX "employee_leaves_deletedAt_idx" ON "employee_leaves"("deletedAt");

-- CreateIndex
CREATE INDEX "shifts_employeeId_idx" ON "shifts"("employeeId");

-- CreateIndex
CREATE INDEX "shifts_day_idx" ON "shifts"("day");

-- CreateIndex
CREATE INDEX "shifts_deletedAt_idx" ON "shifts"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "shifts_employeeId_day_slot_key" ON "shifts"("employeeId", "day", "slot");

-- CreateIndex
CREATE INDEX "shift_history_shiftId_idx" ON "shift_history"("shiftId");

-- CreateIndex
CREATE INDEX "shift_history_employeeId_idx" ON "shift_history"("employeeId");

-- CreateIndex
CREATE INDEX "shift_history_day_idx" ON "shift_history"("day");

-- CreateIndex
CREATE INDEX "shift_history_createdAt_idx" ON "shift_history"("createdAt");

-- CreateIndex
CREATE INDEX "shift_history_action_idx" ON "shift_history"("action");

-- CreateIndex
CREATE UNIQUE INDEX "shift_constraints_key_key" ON "shift_constraints"("key");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_plateNumber_key" ON "vehicles"("plateNumber");

-- CreateIndex
CREATE INDEX "vehicles_assignedOperatorId_idx" ON "vehicles"("assignedOperatorId");

-- CreateIndex
CREATE INDEX "vehicles_isActive_idx" ON "vehicles"("isActive");

-- CreateIndex
CREATE INDEX "vehicles_deletedAt_idx" ON "vehicles"("deletedAt");

-- CreateIndex
CREATE INDEX "vehicle_locations_vehicleId_recordedAt_idx" ON "vehicle_locations"("vehicleId", "recordedAt");

-- CreateIndex
CREATE INDEX "vehicle_locations_recordedAt_idx" ON "vehicle_locations"("recordedAt");

-- CreateIndex
CREATE INDEX "vehicle_routes_vehicleId_idx" ON "vehicle_routes"("vehicleId");

-- CreateIndex
CREATE INDEX "vehicle_routes_startedAt_idx" ON "vehicle_routes"("startedAt");

-- CreateIndex
CREATE INDEX "optimized_routes_vehicleId_createdAt_idx" ON "optimized_routes"("vehicleId", "createdAt");

-- CreateIndex
CREATE INDEX "optimized_routes_vehicleRouteId_idx" ON "optimized_routes"("vehicleRouteId");

-- CreateIndex
CREATE INDEX "optimized_routes_algorithm_idx" ON "optimized_routes"("algorithm");

-- CreateIndex
CREATE INDEX "optimized_routes_isApplied_idx" ON "optimized_routes"("isApplied");

-- CreateIndex
CREATE INDEX "fuel_reports_vehicleId_idx" ON "fuel_reports"("vehicleId");

-- CreateIndex
CREATE UNIQUE INDEX "fuel_reports_vehicleId_period_key" ON "fuel_reports"("vehicleId", "period");

-- CreateIndex
CREATE INDEX "telemetry_events_vehicleId_timestamp_idx" ON "telemetry_events"("vehicleId", "timestamp");

-- CreateIndex
CREATE INDEX "telemetry_events_type_timestamp_idx" ON "telemetry_events"("type", "timestamp");

-- CreateIndex
CREATE INDEX "telemetry_events_severity_timestamp_idx" ON "telemetry_events"("severity", "timestamp");

-- CreateIndex
CREATE INDEX "messages_senderId_idx" ON "messages"("senderId");

-- CreateIndex
CREATE INDEX "messages_receiverId_isRead_idx" ON "messages"("receiverId", "isRead");

-- CreateIndex
CREATE INDEX "messages_createdAt_idx" ON "messages"("createdAt");

-- CreateIndex
CREATE INDEX "messages_priority_idx" ON "messages"("priority");

-- CreateIndex
CREATE INDEX "messages_deletedAt_idx" ON "messages"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "audio_assets_filename_key" ON "audio_assets"("filename");

-- CreateIndex
CREATE INDEX "audio_assets_filename_idx" ON "audio_assets"("filename");

-- CreateIndex
CREATE INDEX "audio_assets_deletedAt_idx" ON "audio_assets"("deletedAt");

-- CreateIndex
CREATE INDEX "audit_logs_userId_timestamp_idx" ON "audit_logs"("userId", "timestamp");

-- CreateIndex
CREATE INDEX "audit_logs_action_timestamp_idx" ON "audit_logs"("action", "timestamp");

-- CreateIndex
CREATE INDEX "tasks_assignerId_status_idx" ON "tasks"("assignerId", "status");

-- CreateIndex
CREATE INDEX "tasks_dueDate_idx" ON "tasks"("dueDate");

-- CreateIndex
CREATE INDEX "tasks_status_idx" ON "tasks"("status");

-- CreateIndex
CREATE INDEX "task_assignees_userId_taskId_idx" ON "task_assignees"("userId", "taskId");

-- CreateIndex
CREATE INDEX "task_assignees_taskId_idx" ON "task_assignees"("taskId");

-- CreateIndex
CREATE UNIQUE INDEX "task_assignees_taskId_userId_key" ON "task_assignees"("taskId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "system_config_key_key" ON "system_config"("key");

-- CreateIndex
CREATE UNIQUE INDEX "warehouse_items_sku_key" ON "warehouse_items"("sku");

-- CreateIndex
CREATE INDEX "warehouse_items_category_idx" ON "warehouse_items"("category");

-- CreateIndex
CREATE INDEX "warehouse_items_location_idx" ON "warehouse_items"("location");

-- CreateIndex
CREATE INDEX "warehouse_items_isActive_idx" ON "warehouse_items"("isActive");

-- CreateIndex
CREATE INDEX "warehouse_items_deletedAt_idx" ON "warehouse_items"("deletedAt");

-- CreateIndex
CREATE INDEX "warehouse_items_sku_idx" ON "warehouse_items"("sku");

-- CreateIndex
CREATE INDEX "warehouse_transactions_itemId_idx" ON "warehouse_transactions"("itemId");

-- CreateIndex
CREATE INDEX "warehouse_transactions_userId_idx" ON "warehouse_transactions"("userId");

-- CreateIndex
CREATE INDEX "warehouse_transactions_assignedUserId_idx" ON "warehouse_transactions"("assignedUserId");

-- CreateIndex
CREATE INDEX "warehouse_transactions_type_idx" ON "warehouse_transactions"("type");

-- CreateIndex
CREATE INDEX "warehouse_transactions_createdAt_idx" ON "warehouse_transactions"("createdAt");

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_leaves" ADD CONSTRAINT "employee_leaves_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_history" ADD CONSTRAINT "shift_history_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "shifts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_assignedOperatorId_fkey" FOREIGN KEY ("assignedOperatorId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_locations" ADD CONSTRAINT "vehicle_locations_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_routes" ADD CONSTRAINT "vehicle_routes_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "optimized_routes" ADD CONSTRAINT "optimized_routes_vehicleRouteId_fkey" FOREIGN KEY ("vehicleRouteId") REFERENCES "vehicle_routes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "optimized_routes" ADD CONSTRAINT "optimized_routes_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fuel_reports" ADD CONSTRAINT "fuel_reports_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telemetry_events" ADD CONSTRAINT "telemetry_events_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_receiverId_fkey" FOREIGN KEY ("receiverId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_audioAssetId_fkey" FOREIGN KEY ("audioAssetId") REFERENCES "audio_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignerId_fkey" FOREIGN KEY ("assignerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_assignees" ADD CONSTRAINT "task_assignees_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_assignees" ADD CONSTRAINT "task_assignees_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouse_transactions" ADD CONSTRAINT "warehouse_transactions_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "warehouse_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouse_transactions" ADD CONSTRAINT "warehouse_transactions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouse_transactions" ADD CONSTRAINT "warehouse_transactions_assignedUserId_fkey" FOREIGN KEY ("assignedUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

