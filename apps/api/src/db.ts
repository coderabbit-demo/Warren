import pg from 'pg';

export interface Db {
  query<T>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export interface TransactionalDb extends Db {
  transaction<T>(work: (db: Db) => Promise<T>): Promise<T>;
}

export function connectDb(connectionString: string): TransactionalDb {
  const pool = new pg.Pool({ connectionString, max: 10 });
  return {
    async transaction<T>(work: (db: Db) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        const result = await work({
          async query<Row>(text: string, params: unknown[] = []) {
            const result = await client.query(text, params);
            return { rows: result.rows as Row[] };
          },
        });
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    async query<T>(text: string, params: unknown[] = []): Promise<{ rows: T[] }> {
      const result = await pool.query(text, params);
      return { rows: result.rows as T[] };
    },
  };
}
