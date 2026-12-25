-- Tối ưu query sắp xếp mới nhất cho notifications, direct_messages, inventory_transactions và lọc tasks
CREATE INDEX IF NOT EXISTS idx_notifications_timestamp_desc
  ON public.notifications (timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_direct_messages_created_at_desc
  ON public.direct_messages (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tasks_project_section
  ON public.tasks (project_code, is_section_header);

CREATE INDEX IF NOT EXISTS idx_inventory_transactions_created_at_desc
  ON public.inventory_transactions (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_activity_logs_icon_timestamp_desc
  ON public.activity_logs (icon, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_expenses_date_desc
  ON public.expenses (date DESC);
