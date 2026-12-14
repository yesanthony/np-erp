-- NP Simple ERP — 001 schema
-- 人員、客戶、工廠、訂單、品項、費用、出貨、附件、異動紀錄、設定

create type staff_role as enum ('sales','shipping_tw','shipping_cn','manager','admin');
create type order_status as enum ('draft','ordered','in_production','ready','partial_shipped','shipped','closed','cancelled');
create type order_template as enum ('badge','lanyard','misc','ribbon_sub','number_sub');
create type charge_side as enum ('customer','factory');

create table staff (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  code text unique,                 -- 業務代碼 F / YJ / TJ ...
  name_zh text, name_en text,
  role staff_role not null,
  email text unique, ext text,
  can_see_margin boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table factories (
  code text primary key,            -- JH / OD / NI ...
  name text, category text,
  currency text not null default 'NTD',
  is_hub boolean not null default false,
  notes text
);

create table customers (
  code text primary key,            -- 362 / 033 / M59 ...
  owner_sales_id uuid references staff(id),
  assist_sales_id uuid references staff(id),
  shipping_staff_id uuid references staff(id),
  template order_template not null default 'badge',
  po_format text,
  main_mark text,                   -- 正嘜規則
  side_mark text,                   -- 側嘜規則
  packaging_rule text,
  default_delivery text,            -- 預設送貨地點
  payment_terms text,
  default_tooling_usd numeric,
  default_plate_fee_ntd numeric,
  default_factory text references factories(code),
  notes text,
  updated_at timestamptz not null default now()
);

create table customer_ship_methods (
  id uuid primary key default gen_random_uuid(),
  customer_code text not null references customers(code) on delete cascade,
  label text not null,              -- FOB HK BY AIR / CIF BY SZ DHL ...
  carrier text, attn text, declared_name text,
  is_default boolean not null default false,
  use_count int not null default 0
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  order_no text unique not null,    -- JH-362-20261211-YJ-01
  factory_code text not null references factories(code),
  customer_code text not null references customers(code),
  sales_id uuid references staff(id),
  sales_code text not null,
  order_date date not null,
  seq int not null,
  customer_po text,
  logo text,                        -- LOGO / 品名
  template order_template not null default 'badge',
  status order_status not null default 'ordered',
  parent_order_id uuid references orders(id),       -- 主單（子單：彩帶、數字章）
  reorder_of text,                  -- 續訂舊單號
  shared_mold_of text,              -- 共用舊模單號
  artwork_no text,                  -- 圖檔編號 #261227
  size_w text, size_h text, thickness text,
  material text, colors jsonb, accessory text, back_mold text, plating text,
  packaging text, main_mark text, side_mark text,
  ship_terms text,                  -- SHIPPING 欄
  delivery text,                    -- 送貨地點
  due_date date,
  remarks text,
  qty_total int,
  revenue_usd numeric,              -- 營業額（自動計算）
  factory_total numeric,            -- 工廠總金額（自動計算）
  factory_currency text default 'NTD',
  is_legacy boolean not null default false,          -- 歷史匯入
  legacy_text text,                 -- 原始 Word 全文
  created_by uuid references staff(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (factory_code, customer_code, order_date, sales_code, seq)
);
create index on orders (customer_code, order_date desc);
create index on orders (due_date) where status not in ('shipped','closed','cancelled');

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  line_no int not null default 1,
  description text,                 -- 霧鎳 2027 / 金 ...
  qty int not null default 0,
  customer_unit_usd numeric,
  factory_unit numeric
);

create table order_charges (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  side charge_side not null,
  kind text not null,               -- Tooling / 版費 / 模費 / 少量費 / 上機費 / Ribbon / Sticker / 運費
  amount numeric not null,
  currency text not null,
  note text
);

create table shipment_groups (
  id uuid primary key default gen_random_uuid(),
  name text, hub text, planned_date date,
  created_at timestamptz not null default now()
);

create table shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  group_id uuid references shipment_groups(id),
  batch_no int not null default 1,
  qty int,
  planned_date date,
  destination text,                 -- 深圳 / 香港 / 弘力笙 / 緯茂
  ship_method text,
  actual_date date,
  tracking_no text,
  weight_kg numeric,
  freight_ntd numeric,
  handled_by uuid references staff(id),
  note text
);
create index on shipments (planned_date) where actual_date is null;

create table attachments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  kind text not null,               -- artwork / confirm / original_word / photo
  storage_path text not null,
  file_name text,
  uploaded_by uuid references staff(id),
  created_at timestamptz not null default now()
);

create table order_changes (
  id bigserial primary key,
  order_id uuid not null references orders(id) on delete cascade,
  changed_by uuid references staff(id),
  changed_at timestamptz not null default now(),
  table_name text not null,
  field text not null,
  old_value text, new_value text,
  notified boolean not null default false
);

create table settings (
  key text primary key,
  value text not null,
  note text
);
insert into settings values
  ('usd_twd','30','毛利計算匯率'),
  ('remind_days','3','交期前幾天提醒');
