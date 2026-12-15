CREATE TABLE `connection_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`user_id` text NOT NULL,
	`event` text NOT NULL,
	`reason` text,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `connection_events_at_idx` ON `connection_events` (`at`);--> statement-breakpoint
CREATE TABLE `host_samples` (
	`at` integer PRIMARY KEY NOT NULL,
	`rss_mb` integer NOT NULL,
	`heap_mb` integer NOT NULL,
	`cpu_pct` integer NOT NULL,
	`sockets` integer NOT NULL
);
