require('dotenv').config({ override: true })
const bcrypt = require('bcryptjs')
const { PrismaClient } = require('@prisma/client')
const { permissions } = require('../src/constants/permissions')

const prisma = new PrismaClient()

const roleDefs = [
  { code: 'SUPER_ADMIN', name: '超级管理员', description: '系统最高权限账号' },
  { code: 'ADMIN', name: '管理员', description: '后台管理权限' },
  { code: 'EDITOR', name: '内容运营', description: '内容编辑与分发' },
  { code: 'REVIEWER', name: '审核员', description: '风险内容与匹配审核' },
  { code: 'ANALYST', name: '分析员', description: '统计查看只读' },
]

const rolePermissionMap = {
  SUPER_ADMIN: permissions.map((item) => item.key),
  ADMIN: permissions
    .map((item) => item.key)
    .filter((key) => !['perm.manage'].includes(key)),
  EDITOR: ['content.read', 'content.edit', 'content.batch', 'resource.match.run', 'resource.match.view_logs', 'column.manage'],
  REVIEWER: ['content.read', 'review.read', 'review.decide', 'resource.match.review', 'resource.match.view_logs'],
  ANALYST: ['stats.view', 'resource.match.view_logs', 'content.read'],
}

const defaultColumns = [
  {
    slug: 'home-swiper',
    name: '首页轮播',
    description: '首页 Swiper 手动分配展示内容',
    sortOrder: 5,
    allowNoResource: true,
  },
  {
    slug: 'recent-updates',
    name: '最近更新',
    description: '按更新时间展示内容',
    sortOrder: 10,
    allowNoResource: true,
  },
  {
    slug: 'ongoing',
    name: '连载中',
    description: '当前连载中的动画',
    sortOrder: 20,
    allowNoResource: true,
  },
  {
    slug: 'completed',
    name: '已完结',
    description: '已完结动画合集',
    sortOrder: 30,
    allowNoResource: true,
  },
]

async function upsertPermissions() {
  for (const item of permissions) {
    await prisma.permission.upsert({
      where: { key: item.key },
      update: {
        name: item.name,
        description: item.description,
      },
      create: {
        key: item.key,
        name: item.name,
        description: item.description,
      },
    })
  }
}

async function upsertRoles() {
  for (const role of roleDefs) {
    await prisma.role.upsert({
      where: { code: role.code },
      update: {
        name: role.name,
        description: role.description,
      },
      create: role,
    })
  }

  const allPermissions = await prisma.permission.findMany({
    select: { id: true, key: true },
  })
  const permissionIdByKey = new Map(allPermissions.map((item) => [item.key, item.id]))

  for (const role of roleDefs) {
    const dbRole = await prisma.role.findUnique({ where: { code: role.code } })
    const targetKeys = rolePermissionMap[role.code] || []

    await prisma.rolePermission.deleteMany({
      where: { roleId: dbRole.id },
    })

    for (const key of targetKeys) {
      const permissionId = permissionIdByKey.get(key)
      if (!permissionId) continue

      await prisma.rolePermission.create({
        data: {
          roleId: dbRole.id,
          permissionId,
        },
      })
    }
  }
}

async function upsertAdminUser() {
  const username = String(process.env.ADMIN_USERNAME || 'admin').trim()
  const email = String(process.env.ADMIN_EMAIL || 'admin@elysanime.local').trim().toLowerCase()
  const password = String(process.env.ADMIN_PASSWORD || 'admin123456')

  const passwordHash = await bcrypt.hash(password, 10)

  const user = await prisma.user.upsert({
    where: { username },
    update: {
      email,
      passwordHash,
      status: 'ACTIVE',
    },
    create: {
      username,
      email,
      passwordHash,
      status: 'ACTIVE',
    },
  })

  const superRole = await prisma.role.findUnique({ where: { code: 'SUPER_ADMIN' } })
  if (!superRole) throw new Error('SUPER_ADMIN role not found after seed')

  await prisma.userRole.upsert({
    where: {
      userId_roleId: {
        userId: user.id,
        roleId: superRole.id,
      },
    },
    update: {},
    create: {
      userId: user.id,
      roleId: superRole.id,
    },
  })

  const bootstrapInvite = String(process.env.BOOTSTRAP_INVITE_CODE || 'ELYSANIME-INVITE-001').trim().toUpperCase()

  await prisma.inviteCode.upsert({
    where: { code: bootstrapInvite },
    update: {
      status: 'ACTIVE',
      maxUses: 100,
    },
    create: {
      code: bootstrapInvite,
      status: 'ACTIVE',
      maxUses: 100,
      createdById: user.id,
    },
  })

  return { username, email, password, inviteCode: bootstrapInvite }
}

async function upsertDefaultColumns() {
  for (const item of defaultColumns) {
    await prisma.column.upsert({
      where: { slug: item.slug },
      update: {
        name: item.name,
        description: item.description,
        sortOrder: item.sortOrder,
        allowNoResource: item.allowNoResource,
        enabled: true,
      },
      create: {
        ...item,
        enabled: true,
      },
    })
  }
}

async function main() {
  await upsertPermissions()
  await upsertRoles()
  const admin = await upsertAdminUser()
  await upsertDefaultColumns()

  console.log('Seed complete')
  console.log(`Admin username: ${admin.username}`)
  console.log(`Admin email: ${admin.email}`)
  console.log(`Admin password: ${admin.password}`)
  console.log(`Bootstrap invite code: ${admin.inviteCode}`)
}

main()
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
