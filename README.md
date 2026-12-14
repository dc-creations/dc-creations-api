# DC Creations API

Backend for the DC Creations application built with Node.js, Express, PostgreSQL, and Prisma.

## Prerequisites

Before running the project, make sure you have:

- Node.js 18+ installed
- PostgreSQL installed and running
- A PostgreSQL database created for the app
- npm installed

## 1) Install dependencies

From the project root:

```bash
npm install
```

## 2) Create the PostgreSQL database

Open PostgreSQL shell or terminal and create a database:

```bash
createdb dc_creations
```

If you use psql:

```bash
psql -U postgres
CREATE DATABASE dc_creations;
\q
```

## 3) Create the environment file

Create a `.env` file in the project root with the following values:

```env
PORT=8000
DATABASE_URL="postgresql://postgres:yourpassword@localhost:5432/dc_creations?schema=public"
```

Replace:
- `yourpassword` with your PostgreSQL password
- `dc_creations` with your database name if different

## 4) Generate Prisma client

Run:

```bash
npx prisma generate
```

This generates the Prisma client used by the app.

## 5) Create database tables

Run Prisma migrations:

```bash
npm run prisma:migrate
```

This is the same as:

```bash
npx prisma migrate dev
```

This will create all tables based on the Prisma schema in `prisma/schema.prisma`.

## 6) Ensure coupon tables exist

This project includes a helper script for coupon-related tables:

```bash
npm run coupons:setup
```

This script checks whether the coupon tables exist and creates them if missing.

## 7) Start the backend

For development:

```bash
npm run dev
```

For production:

```bash
npm start
```

The server listens on port `8000` by default unless you change `PORT` in the `.env` file.

## Useful scripts

```bash
npm run dev
npm run start
npm run prisma:migrate
npm run prisma:generate
npm run coupons:setup
```

## Common issues

### Database connection error

Check that:
- PostgreSQL is running
- The database name is correct
- The username/password in `DATABASE_URL` are correct
- Your local PostgreSQL server allows connections on port `5432`

### Prisma errors

Try:

```bash
npx prisma generate
npx prisma migrate dev
```

### Missing tables

Run:

```bash
npm run coupons:setup
```

## Quick start summary

```bash
npm install
createdb dc_creations
# create .env file with DATABASE_URL
npx prisma generate
npm run prisma:migrate
npm run coupons:setup
npm run dev
```
