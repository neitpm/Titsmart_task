-- ============================================================================
-- TITSMART / XD SAAs — THIẾT LẬP PG_CRON TRÊN VPS SELF-HOSTED
-- Chạy hằng ngày lúc 01:00 UTC (08:00 sáng GMT+7) để kiểm tra hết hạn gói,
-- gửi thông báo nhắc gia hạn và tự khóa công ty quá hạn ân hạn.
--
-- Lưu ý: Thay `CHANGE_ME_CRON_SECRET_TOKEN` trùng với CRON_SECRET trong
--        `deploy/selfhost/.env`.
--        Dùng `http://kong:8000/functions/v1/subscription-cron` (gọi nội bộ Docker
--        tránh lỗi loopback DNS) hoặc `https://api.<domain>/functions/v1/subscription-cron`.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

DO $$
DECLARE
  v_job_id BIGINT;
BEGIN
  SELECT jobid INTO v_job_id
  FROM cron.job
  WHERE jobname = 'titsmart-subscription-cron-daily'
  LIMIT 1;

  IF v_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;
END $$;

SELECT cron.schedule(
  'titsmart-subscription-cron-daily',
  '0 1 * * *',
  $$
  SELECT net.http_post(
    url := 'http://kong:8000/functions/v1/subscription-cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', 'CHANGE_ME_CRON_SECRET_TOKEN'
    ),
    body := '{}'::jsonb
  ) AS request_id;
  $$
);

-- Kiểm tra job đã đăng ký thành công:
SELECT jobid, jobname, schedule, active, command
FROM cron.job
WHERE jobname = 'titsmart-subscription-cron-daily';
