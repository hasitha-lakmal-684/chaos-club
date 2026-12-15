CREATE TABLE `game_feedback` (
	`game_id` text NOT NULL,
	`user_id` text NOT NULL,
	`fun` integer NOT NULL,
	`difficulty` integer NOT NULL,
	`collaboration` integer NOT NULL,
	`comment` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`game_id`, `user_id`),
	FOREIGN KEY (`game_id`) REFERENCES `games`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
