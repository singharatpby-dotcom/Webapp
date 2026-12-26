import pygame

# บทที่ 2: โครงสร้างและการจัดการคิวเหตุการณ์
# ใช้ Game Loop ดึงเหตุการณ์จากคิวแบบ FIFO ด้วย pygame.event.get()

pygame.init()
screen = pygame.display.set_mode((640, 480))
pygame.display.set_caption("Pygame Event Quest - Lesson 2")

running = True
while running:
    # ดึงเหตุการณ์จากคิวทีละรายการตามลำดับ FIFO
    for event in pygame.event.get():
        if event.type == pygame.QUIT:
            running = False

    pygame.display.flip()

pygame.quit()
