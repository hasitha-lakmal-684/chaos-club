CREATE TABLE `admin_account` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`password_hash` text NOT NULL,
	`salt` text NOT NULL,
	`is_default` integer NOT NULL,
	`updated_at` integer NOT NULL
);
