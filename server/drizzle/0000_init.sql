CREATE TABLE `drift_samples` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`room_id` text NOT NULL,
	`viewer` text NOT NULL,
	`at` integer NOT NULL,
	`playing` integer NOT NULL,
	`expected_s` real NOT NULL,
	`reported_s` real NOT NULL,
	`drift_ms` integer NOT NULL,
	`buffering` integer NOT NULL,
	`since_change_s` real NOT NULL,
	`version` integer NOT NULL,
	`rtt_ms` integer
);
--> statement-breakpoint
CREATE INDEX `drift_samples_room_at_idx` ON `drift_samples` (`room_id`,`at`);--> statement-breakpoint
CREATE TABLE `rooms` (
	`id` text PRIMARY KEY NOT NULL,
	`video_id` text NOT NULL,
	`host_client_id` text NOT NULL,
	`control_mode` text DEFAULT 'all' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`playing` integer DEFAULT false NOT NULL,
	`position` real DEFAULT 0 NOT NULL,
	`state_updated_at` integer NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`last_action` text,
	`last_by` text,
	`last_by_id` text,
	`created_at` integer NOT NULL,
	`last_active_at` integer NOT NULL,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `videos` (
	`id` text PRIMARY KEY NOT NULL,
	`file_name` text NOT NULL,
	`title` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`duration_s` real,
	`warnings` text NOT NULL,
	`source` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `videos_file_name_unique` ON `videos` (`file_name`);