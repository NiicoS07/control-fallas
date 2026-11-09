import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import test from "node:test";
const root = path.resolve(__dirname, "../../..");
const migration = "20261109020000_mantenciones_programadas";
test(
  "migración preserva legacy/catálogos por tenant, asignaciones aisladas y rollback sin pérdida",
  { skip: !process.env.CREDENTIAL_TEST_CONTAINER },
  () => {
    const container = process.env.CREDENTIAL_TEST_CONTAINER!;
    assert.match(container, /^credential-lab-test-/);
    assert.equal(
      execFileSync(
        "docker",
        [
          "inspect",
          "--format",
          '{{ index .Config.Labels "credential-lab-ephemeral" }}',
          container,
        ],
        { encoding: "utf8" },
      ).trim(),
      "true",
    );
    const database = `mantencion_${randomUUID().replace(/-/g, "")}`;
    const directory = mkdtempSync(path.join(tmpdir(), "mantencion-migration-"));
    const run = (statement: string, db = database) =>
      spawnSync(
        "docker",
        [
          "exec",
          "-i",
          container,
          "psql",
          "-X",
          "-U",
          "postgres",
          "-d",
          db,
          "-v",
          "ON_ERROR_STOP=1",
          "-At",
        ],
        { input: statement, encoding: "utf8" },
      );
    const sql = (statement: string, db = database) => {
      const r = run(statement, db);
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    sql(`CREATE DATABASE "${database}"`, "postgres");
    try {
      cpSync(
        path.join(root, "prisma/schema.prisma"),
        path.join(directory, "schema.prisma"),
      );
      for (const name of readdirSync(path.join(root, "prisma/migrations"))) {
        if (/^\d/.test(name) && name >= migration) continue;
        cpSync(
          path.join(root, "prisma/migrations", name),
          path.join(directory, "migrations", name),
          { recursive: true },
        );
      }
      const url = new URL(process.env.DATABASE_URL!);
      url.pathname = `/${database}`;
      execFileSync(
        path.join(root, "node_modules/.bin/prisma"),
        [
          "migrate",
          "deploy",
          "--schema",
          path.join(directory, "schema.prisma"),
        ],
        {
          env: { ...process.env, DATABASE_URL: url.toString() },
          stdio: "pipe",
        },
      );
      sql(`INSERT INTO "Tenant" (id,slug,nombre,"updatedAt") VALUES ('otro','otro','Otra institución',now());
      INSERT INTO "TipoFalla" (id,"tenantId",nombre,"tipoReporte",descripcion,"updatedAt") VALUES
      (1,'tenant_default','Mouse','MANTENCION','Personalizado',now()), (2,'otro','Mouse','FALLA','Del usuario',now()),
      (3,'otro','Teclado','MANTENCION','Personalizado',now()), (4,'otro','Custom','MANTENCION','Conservar',now());
      INSERT INTO "Ticket" (id,titulo,tipo,estado,"asignadoA",descripcion,"updatedAt","fechaActualizacion")
      VALUES (1,'Mantención histórica','MANTENCION','EN_REVISION','soporte-histórico','Conservar datos',now(),now());`);
      const anterior = sql(`SELECT row_to_json(t) FROM "Ticket" t WHERE id=1`);
      sql(
        readFileSync(
          path.join(root, "prisma/migrations", migration, "migration.sql"),
          "utf8",
        ),
      );
      assert.equal(
        sql(
          `SELECT count(*) FROM "TipoFalla" WHERE nombre IN ('Mouse','Teclado') AND "tipoReporte"='FALLA'`,
        ),
        "3",
      );
      assert.equal(
        sql(`SELECT "tipoReporte" FROM "TipoFalla" WHERE id=4`),
        "MANTENCION",
      );
      assert.equal(
        sql(
          `SELECT "mantencionProgramada"||':'||"asignadoA"||':'||estado FROM "Ticket" WHERE id=1`,
        ),
        "false:soporte-histórico:EN_REVISION",
      );
      sql(
        `INSERT INTO "Usuario" (id,"tenantId",email,rol,nombre,rut,telefono,"updatedAt") VALUES ('soporte','tenant_default','s@test','SOPORTE_TECNICO','Nombre','rut','1',now()),('ajeno','otro','a@test','SOPORTE_TECNICO','Ajeno','rut','1',now());`,
      );
      assert.notEqual(
        run(
          `INSERT INTO "MantencionAsignacion" ("tenantId","ticketId","usuarioId",nombre) VALUES ('tenant_default',1,'soporte','Nombre')`,
        ).status,
        0,
        "no permite asignaciones múltiples en legacy",
      );
      // El cierre antiguo no gana resultados por magia.
      assert.equal(
        sql(
          `SELECT count(*) FROM "TicketEquipoItem" WHERE resultado IS NOT NULL`,
        ),
        "0",
      );
      sql(
        readFileSync(
          path.join(root, "prisma/rollback", `${migration}.sql`),
          "utf8",
        ),
      );
      assert.equal(
        sql(`SELECT row_to_json(t) FROM "Ticket" t WHERE id=1`),
        anterior,
      );
      assert.equal(
        sql(`SELECT "tipoReporte" FROM "TipoFalla" WHERE id=1`),
        "MANTENCION",
      );
      assert.equal(
        sql(`SELECT "tipoReporte" FROM "TipoFalla" WHERE id=2`),
        "FALLA",
      );
      sql(
        readFileSync(
          path.join(root, "prisma/rollback", `${migration}.sql`),
          "utf8",
        ),
      );
      sql(
        "ALTER TABLE mantencion_programada_tipos_backup RENAME TO mantencion_programada_tipos_backup_archived",
      );
      sql(
        readFileSync(
          path.join(root, "prisma/migrations", migration, "migration.sql"),
          "utf8",
        ),
      );
      sql(`INSERT INTO "Laboratorio" (id,nombre,"updatedAt") VALUES (1,'Lab',now());
      INSERT INTO "CategoriaMantencion" (id,nombre,"updatedAt") VALUES (1,'Categoría',now());
      INSERT INTO "Ticket" (id,titulo,tipo,"mantencionProgramada",periodo,"laboratorioId","categoriaMantencionId","updatedAt","fechaActualizacion")
      VALUES (2,'Planificada','MANTENCION',true,'2027-1',1,1,now(),now());
      INSERT INTO "MantencionAsignacion" ("tenantId","ticketId","usuarioId",nombre) VALUES ('tenant_default',2,'soporte','Nombre');`);
      assert.notEqual(
        run(
          `INSERT INTO "MantencionAsignacion" ("tenantId","ticketId","usuarioId",nombre) VALUES ('tenant_default',2,'ajeno','Ajeno')`,
        ).status,
        0,
      );
      assert.notEqual(
        run(
          `INSERT INTO "MantencionAsignacion" ("tenantId","ticketId","usuarioId",nombre) VALUES ('tenant_default',2,'soporte','Duplicado')`,
        ).status,
        0,
      );
      const rechazo = run(
        readFileSync(
          path.join(root, "prisma/rollback", `${migration}.sql`),
          "utf8",
        ),
      );
      assert.notEqual(rechazo.status, 0);
      assert.match(rechazo.stderr, /Hay mantenciones programadas/);
      assert.equal(sql(`SELECT count(*) FROM "MantencionAsignacion"`), "1");
    } finally {
      rmSync(directory, { recursive: true, force: true });
      sql(`DROP DATABASE "${database}" WITH (FORCE)`, "postgres");
    }
  },
);
