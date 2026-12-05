ALTER TABLE `links` ADD `domain` text;--> statement-breakpoint
ALTER TABLE `links` ADD `favicon` text;--> statement-breakpoint
ALTER TABLE `links` ADD `disable_og` integer;--> statement-breakpoint
CREATE INDEX `links_domain_idx` ON `links` (`domain`);