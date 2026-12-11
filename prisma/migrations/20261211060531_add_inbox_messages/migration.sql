-- AlterTable
ALTER TABLE `business` ADD COLUMN `autoReplyEnabled` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `autoReplyText` TEXT NULL;

-- CreateTable
CREATE TABLE `Message` (
    `id` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NOT NULL,
    `direction` VARCHAR(191) NOT NULL,
    `text` TEXT NOT NULL,
    `isAuto` BOOLEAN NOT NULL DEFAULT false,
    `providerMessageId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `businessId` VARCHAR(191) NOT NULL,

    UNIQUE INDEX `Message_providerMessageId_key`(`providerMessageId`),
    INDEX `Message_businessId_phone_createdAt_idx`(`businessId`, `phone`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Message` ADD CONSTRAINT `Message_businessId_fkey` FOREIGN KEY (`businessId`) REFERENCES `Business`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
