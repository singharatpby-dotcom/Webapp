import pygame

# บทที่ 1: พื้นฐานและแนวคิดการตรวจจับเหตุการณ์
# เริ่มต้นระบบ Pygame สร้างหน้าต่าง 640x480 และตั้งชื่อหน้าต่าง

pygame.init()

screen = pygame.display.set_mode((640, 480))
pygame.display.set_caption("Pygame Event Quest - Lesson 1")

# แสดงหน้าต่างค้างไว้สักครู่เพื่อให้เห็นผล (สำหรับการทดสอบในระบบปกติ)
running = True
while running:
    for event in pygame.event.get():
        if event.type == pygame.QUIT:
            running = False
    pygame.display.flip()

pygame.quit()
