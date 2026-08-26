-- PostgreSQL requires an enum addition to commit before the new value is used
-- by the tenant/user CHECK constraint in the following migration.
ALTER TYPE "RolUsuario" ADD VALUE 'SUPERADMIN';
