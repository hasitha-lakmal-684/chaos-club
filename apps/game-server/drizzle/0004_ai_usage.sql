ALTER TABLE `agent_tasks` ADD `usage_model` text;--> statement-breakpoint
ALTER TABLE `agent_tasks` ADD `usage_input_tokens` integer;--> statement-breakpoint
ALTER TABLE `agent_tasks` ADD `usage_output_tokens` integer;--> statement-breakpoint
ALTER TABLE `agent_tasks` ADD `usage_cache_read_tokens` integer;--> statement-breakpoint
ALTER TABLE `agent_tasks` ADD `usage_cache_write_tokens` integer;--> statement-breakpoint
ALTER TABLE `agent_tasks` ADD `usage_cost_usd` real;--> statement-breakpoint
ALTER TABLE `agent_tasks` ADD `usage_cost_basis` text;