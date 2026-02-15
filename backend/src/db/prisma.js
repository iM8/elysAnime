const { PrismaClient } = require('@prisma/client')

const globalForPrisma = global

const prisma = globalForPrisma.__elysanimePrisma || new PrismaClient()

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__elysanimePrisma = prisma
}

module.exports = {
  prisma,
}
