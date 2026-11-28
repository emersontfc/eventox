ALTER TABLE `orders` ADD `guest_id` integer REFERENCES guests(id);
--> statement-breakpoint
ALTER TABLE `orders` ADD `guest_name` text NOT NULL DEFAULT '';
