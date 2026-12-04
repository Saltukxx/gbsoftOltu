import { PrismaClient, UserRole, VehicleType, FuelType, ShiftSlot, WarehouseItemCategory, WarehouseItemCondition, WarehouseTransactionType } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { SEED_PASSWORDS } from './seedCredentials';

const prisma = new PrismaClient();

/**
 * Idempotent development seed: safe to run repeatedly.
 * - Users / employees / vehicles / warehouse items are upserted on unique keys.
 * - Locations, shifts and sample warehouse transactions are only created when missing.
 * - Existing users keep their passwords unless SEED_RESET_PASSWORDS=true.
 * Credentials: see SEED_PASSWORDS in ./seedCredentials.ts.
 */
const RESET_PASSWORDS = process.env.SEED_RESET_PASSWORDS === 'true';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Monday 00:00 UTC of the ISO week containing `date` (Sunday belongs to the week that started 6 days earlier). */
function isoWeekMondayUTC(date: Date): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const daysSinceMonday = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - daysSinceMonday * DAY_MS);
}

async function upsertUser(data: { email: string; firstName: string; lastName: string; role: UserRole }, passwordHash: string) {
  return prisma.user.upsert({
    where: { email: data.email },
    update: RESET_PASSWORDS ? { password: passwordHash } : {},
    create: { ...data, password: passwordHash },
  });
}

async function main() {
  console.log('🌱 Starting database seeding...');

  // Core users
  const presidentPassword = await bcrypt.hash(SEED_PASSWORDS.president, 10);
  const president = await upsertUser({ email: 'president@oltubelediyesi.gov.tr', firstName: 'Adem', lastName: 'Celebi', role: UserRole.PRESIDENT }, presidentPassword);
  const adminPassword = await bcrypt.hash(SEED_PASSWORDS.admin, 10);
  const admin = await upsertUser({ email: 'admin@oltubelediyesi.gov.tr', firstName: 'System', lastName: 'Administrator', role: UserRole.ADMIN }, adminPassword);
  const supervisorPassword = await bcrypt.hash(SEED_PASSWORDS.supervisor, 10);
  const supervisor = await upsertUser({ email: 'supervisor@oltubelediyesi.gov.tr', firstName: 'Mehmet', lastName: 'Özkan', role: UserRole.SUPERVISOR }, supervisorPassword);
  const operatorPassword = await bcrypt.hash(SEED_PASSWORDS.operator, 10);
  const operator1 = await upsertUser({ email: 'ahmet.yilmaz@oltubelediyesi.gov.tr', firstName: 'Ahmet', lastName: 'Yılmaz', role: UserRole.OPERATOR }, operatorPassword);
  const operator2 = await upsertUser({ email: 'fatma.kaya@oltubelediyesi.gov.tr', firstName: 'Fatma', lastName: 'Kaya', role: UserRole.OPERATOR }, operatorPassword);
  const messengerPassword = await bcrypt.hash(SEED_PASSWORDS.messenger, 10);
  const messenger = await upsertUser({ email: 'messenger@oltubelediyesi.gov.tr', firstName: 'Ali', lastName: 'Demir', role: UserRole.MESSENGER }, messengerPassword);

  // Create Additional Users for Testing Role Management (10-15 users)
  const additionalUsers = [
    { firstName: 'Mustafa', lastName: 'Şahin', email: 'mustafa.sahin@oltubelediyesi.gov.tr', role: UserRole.OPERATOR },
    { firstName: 'Ayşe', lastName: 'Yıldız', email: 'ayse.yildiz@oltubelediyesi.gov.tr', role: UserRole.OPERATOR },
    { firstName: 'Mehmet', lastName: 'Kurt', email: 'mehmet.kurt@oltubelediyesi.gov.tr', role: UserRole.SUPERVISOR },
    { firstName: 'Zeynep', lastName: 'Aydın', email: 'zeynep.aydin@oltubelediyesi.gov.tr', role: UserRole.OPERATOR },
    { firstName: 'Hasan', lastName: 'Çelik', email: 'hasan.celik@oltubelediyesi.gov.tr', role: UserRole.MESSENGER },
    { firstName: 'Elif', lastName: 'Arslan', email: 'elif.arslan@oltubelediyesi.gov.tr', role: UserRole.OPERATOR },
    { firstName: 'Burak', lastName: 'Özdemir', email: 'burak.ozdemir@oltubelediyesi.gov.tr', role: UserRole.SUPERVISOR },
    { firstName: 'Selin', lastName: 'Doğan', email: 'selin.dogan@oltubelediyesi.gov.tr', role: UserRole.MESSENGER },
    { firstName: 'Emre', lastName: 'Kılıç', email: 'emre.kilic@oltubelediyesi.gov.tr', role: UserRole.OPERATOR },
    { firstName: 'Deniz', lastName: 'Şimşek', email: 'deniz.simsek@oltubelediyesi.gov.tr', role: UserRole.ADMIN },
    { firstName: 'Cem', lastName: 'Yılmaz', email: 'cem.yilmaz@oltubelediyesi.gov.tr', role: UserRole.OPERATOR },
    { firstName: 'Gizem', lastName: 'Koç', email: 'gizem.koc@oltubelediyesi.gov.tr', role: UserRole.MESSENGER },
    { firstName: 'Onur', lastName: 'Akar', email: 'onur.akar@oltubelediyesi.gov.tr', role: UserRole.SUPERVISOR },
    { firstName: 'Seda', lastName: 'Türk', email: 'seda.turk@oltubelediyesi.gov.tr', role: UserRole.OPERATOR },
    { firstName: 'Can', lastName: 'Avcı', email: 'can.avci@oltubelediyesi.gov.tr', role: UserRole.MESSENGER },
  ];

  const commonPassword = await bcrypt.hash(SEED_PASSWORDS.user, 10);
  const createdUsers = [];

  for (const userData of additionalUsers) {
    createdUsers.push(await upsertUser(userData, commonPassword));
  }

  // Employee rows for every OPERATOR / SUPERVISOR user, so shift generation has people.
  // availability {} = available for all slots; performanceScore on a 0-100 scale.
  const employeeSpecs: Array<{ userId: string; department: string; position: string; skills: string[]; performanceScore: number }> = [
    { userId: supervisor.id, department: 'Operations', position: 'Operations Supervisor', skills: ['management', 'planning', 'coordination'], performanceScore: 90 },
    { userId: operator1.id, department: 'Field Operations', position: 'Vehicle Operator', skills: ['driving', 'maintenance', 'cleaning'], performanceScore: 84 },
    { userId: operator2.id, department: 'Field Operations', position: 'Vehicle Operator', skills: ['driving', 'cleaning', 'waste_management'], performanceScore: 94 },
  ];
  const extraSkillSets = [
    ['driving', 'cleaning'],
    ['cleaning', 'waste_management'],
    ['driving', 'maintenance'],
  ];
  createdUsers
    .filter(u => u.role === UserRole.OPERATOR || u.role === UserRole.SUPERVISOR)
    .forEach((u, i) => {
      const isSupervisor = u.role === UserRole.SUPERVISOR;
      employeeSpecs.push({
        userId: u.id,
        department: isSupervisor ? 'Operations' : 'Field Operations',
        position: isSupervisor ? 'Field Supervisor' : 'Vehicle Operator',
        skills: isSupervisor ? ['management', 'coordination'] : extraSkillSets[i % extraSkillSets.length],
        performanceScore: 70 + ((i * 7) % 26), // deterministic 70-95
      });
    });

  const employees = [];
  for (const [i, spec] of employeeSpecs.entries()) {
    let employeeNumber = `EMP${String(i + 1).padStart(3, '0')}`;
    const numberOwner = await prisma.employee.findUnique({ where: { employeeNumber }, select: { userId: true } });
    if (numberOwner && numberOwner.userId !== spec.userId) {
      employeeNumber = `EMP-${spec.userId.slice(0, 8)}`; // number taken by a non-seed employee
    }
    employees.push(
      await prisma.employee.upsert({
        where: { userId: spec.userId },
        // Normalize legacy rows (0-5 scores, restrictive availability) on re-run
        update: { performanceScore: spec.performanceScore, skills: spec.skills, deletedAt: null, isActive: true },
        create: {
          userId: spec.userId,
          employeeNumber,
          department: spec.department,
          position: spec.position,
          skills: spec.skills,
          performanceScore: spec.performanceScore,
          maxHoursPerWeek: 40,
          availability: {},
        },
      })
    );
  }
  const operator1Employee = employees[1];
  const operator2Employee = employees[2];

  // Create Vehicles
  const vehicle1 = await prisma.vehicle.upsert({
    where: { plateNumber: '25 OLT 001' },
    update: {},
    create: {
      plateNumber: '25 OLT 001',
      type: VehicleType.TRUCK,
      model: 'Ford Transit',
      year: 2022,
      fuelType: FuelType.DIESEL,
      fuelCapacity: 80,
      assignedOperatorId: operator1Employee.id,
      lastMaintenanceDate: new Date('2024-01-15'),
      nextMaintenanceDate: new Date('2024-04-15'),
    },
  });

  const vehicle2 = await prisma.vehicle.upsert({
    where: { plateNumber: '25 OLT 002' },
    update: {},
    create: {
      plateNumber: '25 OLT 002',
      type: VehicleType.TRUCK,
      model: 'Mercedes Sprinter',
      year: 2021,
      fuelType: FuelType.DIESEL,
      fuelCapacity: 75,
      assignedOperatorId: operator2Employee.id,
      lastMaintenanceDate: new Date('2024-02-01'),
      nextMaintenanceDate: new Date('2024-05-01'),
    },
  });

  const vehicle3 = await prisma.vehicle.upsert({
    where: { plateNumber: '25 OLT 003' },
    update: {},
    create: {
      plateNumber: '25 OLT 003',
      type: VehicleType.CAR,
      model: 'Toyota Corolla',
      year: 2023,
      fuelType: FuelType.GASOLINE,
      fuelCapacity: 50,
      lastMaintenanceDate: new Date('2024-01-20'),
      nextMaintenanceDate: new Date('2024-04-20'),
    },
  });

  // Shift constraints: snake_case keys read by services/shiftValidation.ts
  await prisma.shiftConstraint.deleteMany({
    where: { key: { in: ['maxHoursPerWeek', 'minRestHours', 'maxConsecutiveDays'] } }, // legacy keys
  });
  const constraints = [
    { key: 'max_hours_per_week', value: 40, notes: 'Maximum working hours per week (ISO week) per employee' },
    { key: 'min_rest_hours', value: 12, notes: 'Minimum rest hours between shifts' },
    { key: 'max_consecutive_days', value: 6, notes: 'Maximum consecutive working days' },
  ];
  for (const c of constraints) {
    await prisma.shiftConstraint.upsert({ where: { key: c.key }, update: {}, create: c });
  }

  // Create sample shifts for current week
  // Days are stored at UTC midnight; week starts Monday (also when run on Sunday)
  const startOfWeek = isoWeekMondayUTC(new Date());

  for (let i = 0; i < 5; i++) { // Monday to Friday
    const shiftDate = new Date(startOfWeek.getTime() + i * DAY_MS);

    // Morning shift for operator1
    await prisma.shift.upsert({
      where: {
        employeeId_day_slot: {
          employeeId: operator1Employee.id,
          day: shiftDate,
          slot: ShiftSlot.MORNING,
        },
      },
      update: {},
      create: {
        employeeId: operator1Employee.id,
        day: shiftDate,
        slot: ShiftSlot.MORNING,
        efficiencyScore: 0.9,
      },
    });

    // Afternoon shift for operator2
    if (i < 4) { // Monday to Thursday
      await prisma.shift.upsert({
        where: {
          employeeId_day_slot: {
            employeeId: operator2Employee.id,
            day: shiftDate,
            slot: ShiftSlot.AFTERNOON,
          },
        },
        update: {},
        create: {
          employeeId: operator2Employee.id,
          day: shiftDate,
          slot: ShiftSlot.AFTERNOON,
          efficiencyScore: 0.85,
        },
      });
    }
  }

  // Create sample vehicle locations within Oltu, Erzurum
  // Oltu center coordinates: [41.987, 40.540] (longitude, latitude)
  // Creating realistic cleaning vehicle locations in different neighborhoods of Oltu
  const oltuCenter = { lat: 40.540, lng: 41.987 };
  
  // Realistic locations for cleaning vehicles within Oltu boundaries
  // Each vehicle starts from a different neighborhood/area
  const baseLocations = [
    { 
      lat: 40.540, 
      lng: 41.987,
      name: 'Oltu Merkez (City Center)',
      area: 'Main cleaning route - downtown area'
    },
    { 
      lat: 40.545, 
      lng: 41.992,
      name: 'Yeni Mahalle (New Neighborhood)',
      area: 'Residential area cleaning route'
    },
    { 
      lat: 40.535, 
      lng: 41.982,
      name: 'Eski Mahalle (Old Neighborhood)',
      area: 'Historical area cleaning route'
    },
  ];

  for (const [index, vehicle] of [vehicle1, vehicle2, vehicle3].entries()) {
    const baseLoc = baseLocations[index];
    // Idempotent: only seed sample locations for vehicles that have none
    if ((await prisma.vehicleLocation.count({ where: { vehicleId: vehicle.id } })) > 0) continue;
    
    // Create realistic movement patterns for cleaning vehicles
    // They move in a small radius around their assigned area
    for (let i = 0; i < 10; i++) {
      const recordedAt = new Date();
      recordedAt.setHours(recordedAt.getHours() - i);
      recordedAt.setMinutes(recordedAt.getMinutes() - Math.floor(Math.random() * 60));

      // Small random variation within Oltu boundaries (max ~500m radius)
      // This simulates vehicles moving through streets in their assigned area
      const latVariation = (Math.random() - 0.5) * 0.008; // ~500m max variation
      const lngVariation = (Math.random() - 0.5) * 0.008; // ~500m max variation
      
      // Simulate realistic cleaning vehicle speeds (5-25 km/h typical for street cleaning)
      const speed = 5 + Math.random() * 20; // 5-25 km/h
      
      // Simulate realistic heading based on movement pattern
      // Cleaning vehicles typically move in patterns, not completely random
      const baseHeading = (i * 36) % 360; // Gradual rotation
      const heading = baseHeading + (Math.random() - 0.5) * 30; // Small variation

      await prisma.vehicleLocation.create({
        data: {
          vehicleId: vehicle.id,
          latitude: baseLoc.lat + latVariation,
          longitude: baseLoc.lng + lngVariation,
          speed: Math.round(speed * 10) / 10, // Round to 1 decimal
          heading: Math.round(heading),
          recordedAt,
        },
      });
    }
    
    // Also create a current location (most recent) for each vehicle
    const now = new Date();
    await prisma.vehicleLocation.create({
      data: {
        vehicleId: vehicle.id,
        latitude: baseLoc.lat + (Math.random() - 0.5) * 0.005,
        longitude: baseLoc.lng + (Math.random() - 0.5) * 0.005,
        speed: 5 + Math.random() * 15, // Current speed
        heading: Math.random() * 360,
        recordedAt: now,
      },
    });
  }

  // Create sample fuel reports
  const currentMonth = new Date().toISOString().slice(0, 7); // YYYY-MM
  
  await prisma.fuelReport.upsert({
    where: {
      vehicleId_period: {
        vehicleId: vehicle1.id,
        period: currentMonth,
      },
    },
    update: {},
    create: {
      vehicleId: vehicle1.id,
      period: currentMonth,
      consumptionLiters: 120.5,
      predictionLiters: 130.0,
      costPerLiter: 25.50,
      totalCost: 3072.75,
      efficiency: 12.5,
    },
  });

  await prisma.fuelReport.upsert({
    where: {
      vehicleId_period: {
        vehicleId: vehicle2.id,
        period: currentMonth,
      },
    },
    update: {},
    create: {
      vehicleId: vehicle2.id,
      period: currentMonth,
      consumptionLiters: 95.3,
      predictionLiters: 100.0,
      costPerLiter: 25.50,
      totalCost: 2430.15,
      efficiency: 14.2,
    },
  });

  // Create system configuration
  await prisma.systemConfig.upsert({
    where: { key: 'app_version' },
    update: {},
    create: {
      key: 'app_version',
      value: '1.0.0',
      notes: 'Application version',
    },
  });

  await prisma.systemConfig.upsert({
    where: { key: 'maintenance_mode' },
    update: {},
    create: {
      key: 'maintenance_mode',
      value: false,
      notes: 'Application maintenance mode status',
    },
  });

  // Create DEPO_KULLANICISI User
  const depoPassword = await bcrypt.hash(SEED_PASSWORDS.depo, 10);
  const depoUser = await upsertUser({ email: 'depo@oltubelediyesi.gov.tr', firstName: 'Depo', lastName: 'Kullanıcısı', role: UserRole.DEPO_KULLANICISI }, depoPassword);

  // Create Warehouse Items
  const warehouseItems = [
    {
      name: 'Kazma',
      description: 'Çelik kazma, saplı',
      category: WarehouseItemCategory.TOOLS,
      sku: 'WH-TOOL-001',
      quantity: 15,
      location: 'Depo A - Raflar 1-3',
      condition: WarehouseItemCondition.GOOD,
    },
    {
      name: 'Kürek',
      description: 'Plastik kürek, çeşitli boyutlar',
      category: WarehouseItemCategory.TOOLS,
      sku: 'WH-TOOL-002',
      quantity: 25,
      location: 'Depo A - Raflar 1-3',
      condition: WarehouseItemCondition.GOOD,
    },
    {
      name: 'Çöp Torbası',
      description: 'Büyük boy çöp torbaları, 100 adet paket',
      category: WarehouseItemCategory.SUPPLIES,
      sku: 'WH-SUP-001',
      quantity: 50,
      location: 'Depo B - Raflar 4-6',
      condition: WarehouseItemCondition.EXCELLENT,
    },
    {
      name: 'Temizlik Malzemesi',
      description: 'Çamaşır suyu, deterjan vb.',
      category: WarehouseItemCategory.SUPPLIES,
      sku: 'WH-SUP-002',
      quantity: 30,
      location: 'Depo B - Raflar 4-6',
      condition: WarehouseItemCondition.GOOD,
    },
    {
      name: 'Traktör',
      description: 'Tarım traktörü, bakımlı',
      category: WarehouseItemCategory.VEHICLES,
      sku: 'WH-VEH-001',
      quantity: 2,
      location: 'Garaj - Park Alanı 1',
      condition: WarehouseItemCondition.GOOD,
    },
    {
      name: 'Kamyon',
      description: 'Çöp toplama kamyonu',
      category: WarehouseItemCategory.VEHICLES,
      sku: 'WH-VEH-002',
      quantity: 5,
      location: 'Garaj - Park Alanı 2',
      condition: WarehouseItemCondition.FAIR,
    },
    {
      name: 'Jeneratör',
      description: 'Dizel jeneratör, 50kW',
      category: WarehouseItemCategory.EQUIPMENT,
      sku: 'WH-EQP-001',
      quantity: 3,
      location: 'Depo C - Özel Alan',
      condition: WarehouseItemCondition.EXCELLENT,
    },
    {
      name: 'Çim Biçme Makinesi',
      description: 'Benzinli çim biçme makinesi',
      category: WarehouseItemCategory.EQUIPMENT,
      sku: 'WH-EQP-002',
      quantity: 8,
      location: 'Depo A - Raflar 7-9',
      condition: WarehouseItemCondition.GOOD,
    },
    {
      name: 'Asfalt Malzemesi',
      description: 'Asfalt yama malzemesi, ton',
      category: WarehouseItemCategory.MATERIALS,
      sku: 'WH-MAT-001',
      quantity: 20,
      location: 'Depo D - Açık Alan',
      condition: WarehouseItemCondition.GOOD,
    },
    {
      name: 'Beton Blok',
      description: 'Beton blok, çeşitli boyutlar',
      category: WarehouseItemCategory.MATERIALS,
      sku: 'WH-MAT-002',
      quantity: 100,
      location: 'Depo D - Açık Alan',
      condition: WarehouseItemCondition.GOOD,
    },
  ];

  // Items are upserted by SKU; the initial ADJUSTMENT transaction is written only on first creation
  const createdItems = [];
  let newItems = 0;
  for (const itemData of warehouseItems) {
    const existing = await prisma.warehouseItem.findUnique({ where: { sku: itemData.sku } });
    if (existing) {
      createdItems.push(existing);
      continue;
    }
    const item = await prisma.warehouseItem.create({ data: itemData });
    newItems++;
    createdItems.push(item);
    await prisma.warehouseTransaction.create({
      data: {
        itemId: item.id,
        type: WarehouseTransactionType.ADJUSTMENT,
        userId: depoUser.id,
        quantity: item.quantity,
        previousQuantity: 0,
        newQuantity: item.quantity,
        notes: 'İlk kayıt - Depo sistemi kurulumu',
      },
    });
  }

  // Sample checkout + partial transfer, only once (guarded by the checkout's existence)
  const sampleCheckoutExists = await prisma.warehouseTransaction.findFirst({
    where: { itemId: createdItems[0].id, type: WarehouseTransactionType.CHECK_OUT, assignedUserId: operator1.id },
  });
  if (!sampleCheckoutExists) {
    const tool = await prisma.warehouseItem.update({
      where: { id: createdItems[0].id },
      data: { quantity: { decrement: 2 } },
    });
    await prisma.warehouseTransaction.create({
      data: {
        itemId: tool.id,
        type: WarehouseTransactionType.CHECK_OUT,
        userId: depoUser.id,
        assignedUserId: operator1.id,
        quantity: 2,
        previousQuantity: tool.quantity + 2,
        newQuantity: tool.quantity,
        notes: 'Operatör Ahmet Yılmaz için çıkış yapıldı',
      },
    });

    // Partial transfer: source keeps its record, destination gets its own record (sku@location)
    const transferLocation = 'Depo B - Raflar 10-12';
    const source = await prisma.warehouseItem.update({
      where: { id: createdItems[1].id },
      data: { quantity: { decrement: 5 } },
    });
    const destination = await prisma.warehouseItem.upsert({
      where: { sku: `${source.sku}@${transferLocation}` },
      update: { quantity: { increment: 5 } },
      create: {
        name: source.name,
        description: source.description,
        category: source.category,
        sku: `${source.sku}@${transferLocation}`,
        quantity: 5,
        location: transferLocation,
        condition: source.condition,
      },
    });
    await prisma.warehouseTransaction.createMany({
      data: [
        {
          itemId: source.id,
          type: WarehouseTransactionType.TRANSFER,
          userId: depoUser.id,
          quantity: 5,
          previousQuantity: source.quantity + 5,
          newQuantity: source.quantity,
          transferToLocation: transferLocation,
          notes: 'Depo içi transfer',
        },
        {
          itemId: destination.id,
          type: WarehouseTransactionType.TRANSFER,
          userId: depoUser.id,
          quantity: 5,
          previousQuantity: destination.quantity - 5,
          newQuantity: destination.quantity,
          transferToLocation: transferLocation,
          notes: `${source.location} konumundan transfer alındı`,
        },
      ],
    });
  }

  console.log('✅ Database seeding completed successfully!');
  console.log('📊 Summary:');
  console.log(`👥 Users: ${7 + additionalUsers.length}`);
  console.log(`👷 Employees: ${employees.length}`);
  console.log(`📦 Warehouse items: ${createdItems.length} (${newItems} new)`);
  console.log('');
  console.log('🔐 Login credentials (new users; existing users keep their password unless SEED_RESET_PASSWORDS=true):');
  console.log(`President: president@oltubelediyesi.gov.tr / ${SEED_PASSWORDS.president}`);
  console.log(`Admin: admin@oltubelediyesi.gov.tr / ${SEED_PASSWORDS.admin}`);
  console.log(`Supervisor: supervisor@oltubelediyesi.gov.tr / ${SEED_PASSWORDS.supervisor}`);
  console.log(`Operators: ahmet.yilmaz@ / fatma.kaya@oltubelediyesi.gov.tr / ${SEED_PASSWORDS.operator}`);
  console.log(`Messenger: messenger@oltubelediyesi.gov.tr / ${SEED_PASSWORDS.messenger}`);
  console.log(`Depo Kullanıcısı: depo@oltubelediyesi.gov.tr / ${SEED_PASSWORDS.depo}`);
  console.log(`Additional users: <email> / ${SEED_PASSWORDS.user}`);
}

main()
  .catch((e) => {
    console.error('❌ Error during seeding:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });