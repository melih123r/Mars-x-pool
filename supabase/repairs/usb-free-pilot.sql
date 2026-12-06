-- Initially disabled. Operator access plus an atomic singleton binds one phone.
CREATE TABLE marsx_pool.usb_free_pilot (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 enabled boolean NOT NULL DEFAULT false,
 user_id text, install_id text, device_id text,
 last_request_ms bigint NOT NULL DEFAULT 0,
 refresh_hash text,
 CHECK ((user_id IS NULL AND install_id IS NULL AND device_id IS NULL) OR
        (user_id IS NOT NULL AND install_id IS NOT NULL AND device_id IS NOT NULL))
);
ALTER TABLE marsx_pool.usb_free_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON marsx_pool.usb_free_pilot FROM PUBLIC, anon, authenticated;
INSERT INTO marsx_pool.usb_free_pilot(singleton) VALUES(true);
-- Rollback: UPDATE marsx_pool.usb_free_pilot SET enabled=false WHERE singleton=true;
-- Do not remove the binding on retries or delete existing users/devices.
