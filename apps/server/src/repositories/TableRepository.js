// Shared reads and writes for one table, described by a spec:
//
//   {
//     table: 'rooms',
//     key: ['id'],                                   the primary key's fields
//     fields: [
//       { field: 'id', column: 'id' },
//       { field: 'options', column: 'options_json', type: 'json' },   stored as JSON text
//       { field: 'ready', column: 'ready', type: 'boolean' },         stored as 0 / 1
//     ],
//   }
//
// Records are plain objects with the spec's field names (camelCase); rows are what SQLite holds.
// Every column name in the SQL comes from the spec, never from a request. Subclasses add the
// table's own queries with `select(whereSql, ...params)`.

// --- Row <-> record -----------------------------------------------------

function toColumnValue(fieldSpec, value) {
    if (value === undefined || value === null) {
        return null;
    }
    if (fieldSpec.type === 'json') {
        return JSON.stringify(value);
    }
    if (fieldSpec.type === 'boolean') {
        return value ? 1 : 0;
    }
    return value;
}

function toFieldValue(fieldSpec, value) {
    if (value === null) {
        return null;
    }
    if (fieldSpec.type === 'json') {
        return JSON.parse(value);
    }
    if (fieldSpec.type === 'boolean') {
        return value === 1;
    }
    return value;
}

// --- Repository ---------------------------------------------------------

export class TableRepository {
    // Prepared statements built on first use, by changed fields and by WHERE clause.
    #updateStatements = new Map();
    #selectStatements = new Map();

    /** `database` is a Database (anything with `prepare`), `spec` the table's description. */
    constructor(database, spec) {
        this.database = database;
        this.spec = spec;
        this.fieldsByName = new Map(spec.fields.map((fieldSpec) => [fieldSpec.field, fieldSpec]));

        const columns = spec.fields.map((fieldSpec) => fieldSpec.column);
        const keyWhere = this.#keyWhereSql();
        this.statements = {
            get: database.prepare(`SELECT * FROM ${spec.table} WHERE ${keyWhere}`),
            insert: database.prepare(
                `INSERT INTO ${spec.table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
            ),
            remove: database.prepare(`DELETE FROM ${spec.table} WHERE ${keyWhere}`),
        };
    }

    // --- Reads ----------------------------------------------------------

    /** The record with this key (`{ id }`, or `{ roomId, playerId }`...), or null. */
    get(key) {
        const row = this.statements.get.get(...this.#keyValues(key));
        if (!row) {
            return null;
        }
        return this.toRecord(row);
    }

    /**
     * The records matching `whereSql` (SQL after WHERE, with ? placeholders for `params`). For
     * subclasses: the SQL must be written in code, never built from input.
     */
    select(whereSql, ...params) {
        let statement = this.#selectStatements.get(whereSql);
        if (!statement) {
            statement = this.database.prepare(`SELECT * FROM ${this.spec.table} WHERE ${whereSql}`);
            this.#selectStatements.set(whereSql, statement);
        }
        const rows = statement.all(...params);
        return rows.map((row) => this.toRecord(row));
    }

    toRecord(row) {
        const record = {};
        for (const fieldSpec of this.spec.fields) {
            record[fieldSpec.field] = toFieldValue(fieldSpec, row[fieldSpec.column]);
        }
        return record;
    }

    // --- Writes ---------------------------------------------------------

    /** Inserts `record` (every field; missing ones are stored as null) and returns it as read back. */
    insert(record) {
        const values = this.spec.fields.map((fieldSpec) => toColumnValue(fieldSpec, record[fieldSpec.field]));
        this.statements.insert.run(...values);
        return this.get(this.#keyOf(record));
    }

    /**
     * Writes `changes` (some of the record's fields) to the record with this key and returns it as
     * read back, or null when there is no such record. Key fields can't be changed.
     */
    update(key, changes) {
        const fieldNames = Object.keys(changes);
        if (fieldNames.length === 0) {
            return this.get(key);
        }

        const fieldSpecs = fieldNames.map((field) => this.#fieldSpec(field));
        const values = fieldSpecs.map((fieldSpec) => toColumnValue(fieldSpec, changes[fieldSpec.field]));
        const result = this.#updateStatement(fieldNames).run(...values, ...this.#keyValues(key));
        if (result.changes === 0) {
            return null;
        }
        return this.get(key);
    }

    /** Deletes the record with this key; returns whether there was one. */
    delete(key) {
        const result = this.statements.remove.run(...this.#keyValues(key));
        return result.changes > 0;
    }

    // --- Helpers --------------------------------------------------------

    #fieldSpec(field) {
        const fieldSpec = this.fieldsByName.get(field);
        if (!fieldSpec) {
            throw new Error(`${this.spec.table} has no field ${field}`);
        }
        if (this.spec.key.includes(field)) {
            throw new Error(`${this.spec.table}.${field} is part of the key and can't change`);
        }
        return fieldSpec;
    }

    #keyWhereSql() {
        const conditions = this.spec.key.map((field) => `${this.fieldsByName.get(field).column} = ?`);
        return conditions.join(' AND ');
    }

    #keyOf(record) {
        const key = {};
        for (const field of this.spec.key) {
            key[field] = record[field];
        }
        return key;
    }

    #keyValues(key) {
        return this.spec.key.map((field) => key[field]);
    }

    // One prepared UPDATE per set of changed fields, built on first use.
    #updateStatement(fieldNames) {
        const cacheKey = fieldNames.join(',');
        let statement = this.#updateStatements.get(cacheKey);
        if (!statement) {
            const assignments = fieldNames.map((field) => `${this.fieldsByName.get(field).column} = ?`);
            statement = this.database.prepare(
                `UPDATE ${this.spec.table} SET ${assignments.join(', ')} WHERE ${this.#keyWhereSql()}`,
            );
            this.#updateStatements.set(cacheKey, statement);
        }
        return statement;
    }
}
