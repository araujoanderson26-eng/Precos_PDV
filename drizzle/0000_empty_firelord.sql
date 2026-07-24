CREATE TABLE `tax_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`scope` text NOT NULL,
	`scope_value` text NOT NULL,
	`ncm` text DEFAULT '' NOT NULL,
	`product_type` text DEFAULT '' NOT NULL,
	`ipi` real DEFAULT 0 NOT NULL,
	`mva` real DEFAULT 0 NOT NULL,
	`icms_out` real DEFAULT 0 NOT NULL,
	`icms_in` real DEFAULT 0 NOT NULL,
	`fcp` real DEFAULT 0 NOT NULL,
	`pis_cofins` real DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL
);
