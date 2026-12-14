-- ============================================================================
-- LabFlow Offline-First PWA — Supabase PostgreSQL & Realtime Schema (Milestone 4)
-- ============================================================================
-- Run this entire script once in your Supabase project:
--   Dashboard -> SQL Editor -> New Query -> Paste & Run
--
-- Multi-device design notes:
--   1. Every table includes `lab_id` (default 'default') so multiple labs or
--      branches can share one Supabase project cleanly.
--   2. Orders & order_tests use client-generated UUID primary keys so phones
--      can mint records completely offline and sync without PK collisions.
--   3. `work_date` is stored as YYYY-MM-DD text in the hospital's local
--      timezone (Africa/Khartoum, UTC+2) to avoid UTC midnight rollover drift.
--   4. A server-side trigger mirrors the Wait-All rule: when the final
--      PENDING test of an order flips to DONE (even from different phones),
--      the parent order automatically transitions COLLECTED -> COMPLETE.
-- ============================================================================

-- 1. Tests Catalog (39-test hospital menu, editable from any staff device)
CREATE TABLE IF NOT EXISTS public.tests_catalog (
  lab_id       TEXT        NOT NULL DEFAULT 'default',
  id           TEXT        NOT NULL,
  name_en      TEXT        NOT NULL,
  name_ar      TEXT        NOT NULL,
  section      TEXT        NOT NULL CHECK (section IN ('serology', 'hematology', 'chemistry', 'hormones', 'parasitology')),
  price_sdg    INTEGER     NOT NULL DEFAULT 0 CHECK (price_sdg >= 0),
  active       BOOLEAN     NOT NULL DEFAULT TRUE,
  result_type  TEXT        NOT NULL CHECK (result_type IN ('qualitative', 'numeric', 'panel')),
  panel_mode   TEXT        NULL CHECK (panel_mode IS NULL OR panel_mode IN ('qualitative', 'fields')),
  sub_fields   JSONB       NULL,
  options      JSONB       NULL,
  ref_min      DOUBLE PRECISION NULL,
  ref_max      DOUBLE PRECISION NULL,
  ref_min_f    DOUBLE PRECISION NULL,
  ref_max_f    DOUBLE PRECISION NULL,
  unit         TEXT        NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (lab_id, id)
);

-- 2. Orders (Parent daily visit minted at Paid Check-In)
CREATE TABLE IF NOT EXISTS public.orders (
  id            UUID        PRIMARY KEY,
  lab_id        TEXT        NOT NULL DEFAULT 'default',
  work_date     TEXT        NOT NULL, -- Local YYYY-MM-DD
  lab_number    INTEGER     NOT NULL CHECK (lab_number > 0),
  patient_name  TEXT        NOT NULL,
  age           TEXT        NULL,
  sex           TEXT        NOT NULL DEFAULT '' CHECK (sex IN ('M', 'F', '')),
  receipt_no    TEXT        NULL,
  total_paid    INTEGER     NOT NULL DEFAULT 0 CHECK (total_paid >= 0),
  is_exempt     BOOLEAN     NOT NULL DEFAULT FALSE,
  status        TEXT        NOT NULL DEFAULT 'COLLECTED' CHECK (status IN ('COLLECTED', 'COMPLETE', 'READY', 'DELIVERED')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  ready_at      TIMESTAMPTZ NULL,
  delivered_at  TIMESTAMPTZ NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Non-unique index on (lab_id, work_date, lab_number) intentionally allows
-- offline-first phones to sync without rejecting concurrent offline check-ins.
CREATE INDEX IF NOT EXISTS idx_orders_lab_date_num
  ON public.orders (lab_id, work_date, lab_number);

CREATE INDEX IF NOT EXISTS idx_orders_lab_date_status
  ON public.orders (lab_id, work_date, status);

CREATE INDEX IF NOT EXISTS idx_orders_lab_date_receipt
  ON public.orders (lab_id, work_date, receipt_no)
  WHERE receipt_no IS NOT NULL;

-- 3. Order Tests (Child bench items linked to sections)
CREATE TABLE IF NOT EXISTS public.order_tests (
  id            UUID        PRIMARY KEY,
  lab_id        TEXT        NOT NULL DEFAULT 'default',
  order_id      UUID        NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  test_id       TEXT        NOT NULL,
  section       TEXT        NOT NULL CHECK (section IN ('serology', 'hematology', 'chemistry', 'hormones', 'parasitology')),
  result_value  TEXT        NOT NULL DEFAULT '',
  flag          TEXT        NOT NULL DEFAULT '' CHECK (flag IN ('NORMAL', 'HIGH', 'LOW', 'REACTIVE', 'INVALID', '')),
  status        TEXT        NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DONE')),
  completed_by  TEXT        NULL,
  completed_at  TIMESTAMPTZ NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_tests_order_id
  ON public.order_tests (order_id);

CREATE INDEX IF NOT EXISTS idx_order_tests_lab_section_status
  ON public.order_tests (lab_id, section, status);

-- ============================================================================
-- 4. Automatic updated_at Trigger
-- ============================================================================
CREATE OR REPLACE FUNCTION public.labflow_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tests_catalog_updated_at ON public.tests_catalog;
CREATE TRIGGER trg_tests_catalog_updated_at
  BEFORE UPDATE ON public.tests_catalog
  FOR EACH ROW EXECUTE FUNCTION public.labflow_touch_updated_at();

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.labflow_touch_updated_at();

DROP TRIGGER IF EXISTS trg_order_tests_updated_at ON public.order_tests;
CREATE TRIGGER trg_order_tests_updated_at
  BEFORE UPDATE ON public.order_tests
  FOR EACH ROW EXECUTE FUNCTION public.labflow_touch_updated_at();

-- ============================================================================
-- 5. Server-Side Wait-All Multi-Section Completion Trigger
-- ============================================================================
-- Ensures convergence when 2 different bench phones complete the last two
-- sections of an order concurrently or while temporarily offline.
CREATE OR REPLACE FUNCTION public.labflow_check_order_complete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  pending_count INTEGER;
BEGIN
  IF NEW.status = 'DONE' THEN
    SELECT COUNT(*) INTO pending_count
    FROM public.order_tests
    WHERE order_id = NEW.order_id
      AND status = 'PENDING';

    IF pending_count = 0 THEN
      UPDATE public.orders
      SET status = 'COMPLETE',
          updated_at = now()
      WHERE id = NEW.order_id
        AND status = 'COLLECTED';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_tests_check_complete ON public.order_tests;
CREATE TRIGGER trg_order_tests_check_complete
  AFTER INSERT OR UPDATE OF status ON public.order_tests
  FOR EACH ROW EXECUTE FUNCTION public.labflow_check_order_complete();

-- ============================================================================
-- 6. Privacy-Safe View for Public Ready Board (Numbers Only — No Patient Names)
-- ============================================================================
CREATE OR REPLACE VIEW public.ready_board_numbers AS
SELECT
  id,
  lab_id,
  work_date,
  lab_number,
  status,
  ready_at
FROM public.orders
WHERE status = 'READY';

-- ============================================================================
-- 7. Supabase Realtime Publication Setup
-- ============================================================================
ALTER TABLE public.tests_catalog REPLICA IDENTITY FULL;
ALTER TABLE public.orders        REPLICA IDENTITY FULL;
ALTER TABLE public.order_tests   REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'tests_catalog'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.tests_catalog;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'orders'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'order_tests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.order_tests;
  END IF;
END;
$$;

-- ============================================================================
-- 8. Row Level Security (RLS)
-- ============================================================================
-- Default policy below enables immediate zero-login hospital deployment using
-- the project's anon key + a private lab_id namespace.
-- If you later enable Supabase Auth, replace `USING (true)` with
-- `USING (auth.role() = 'authenticated')`.
ALTER TABLE public.tests_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_tests   ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "labflow_catalog_all" ON public.tests_catalog;
CREATE POLICY "labflow_catalog_all"
  ON public.tests_catalog
  FOR ALL
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "labflow_orders_all" ON public.orders;
CREATE POLICY "labflow_orders_all"
  ON public.orders
  FOR ALL
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "labflow_order_tests_all" ON public.order_tests;
CREATE POLICY "labflow_order_tests_all"
  ON public.order_tests
  FOR ALL
  USING (true)
  WITH CHECK (true);
