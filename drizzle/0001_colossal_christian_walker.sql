CREATE TABLE `products` (
	`code` text PRIMARY KEY NOT NULL,
	`description` text NOT NULL,
	`units_per_box` integer DEFAULT 1 NOT NULL,
	`classification` text DEFAULT '' NOT NULL,
	`fiscal_category` text NOT NULL,
	`ncm` text DEFAULT '' NOT NULL,
	`updated_at` text NOT NULL
);
