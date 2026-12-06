import postgres from 'npm:postgres@3.4.7';
import {gateway} from './handler.ts';
const sql = postgres(Deno.env.get('MARSX_POOL_DATABASE_URL') || Deno.env.get('SUPABASE_DB_URL') || '', {max:1,prepare:false,connect_timeout:5,idle_timeout:20});
const store = {
  lock: (callback: any) => sql.begin(async (tx: any) => {
    await tx`SET LOCAL lock_timeout = '2s'`;
    const rows = await tx`SELECT * FROM marsx_pool.usb_free_pilot WHERE singleton = true FOR UPDATE`;
    return callback(rows[0], async (s: any) => {
      await tx`UPDATE marsx_pool.usb_free_pilot SET user_id=${s.user_id}, install_id=${s.install_id}, device_id=${s.device_id}, last_request_ms=${s.last_request_ms}, refresh_hash=${s.refresh_hash} WHERE singleton=true`;
    });
  }),
};
Deno.serve(gateway((key) => Deno.env.get(key), store));
