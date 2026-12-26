import pygame

# บทที่ 3: การตรวจจับเหตุการณ์จากคีย์บอร์ด
# ตรวจจับ KEYDOWN/KEYUP และใช้ pygame.key.get_pressed()

pygame.init()
screen = pygame.display.set_mode((640, 480))
pygame.display.set_caption("Pygame Event Quest - Lesson 3")
clock = pygame.time.Clock()

running = True
while running:
    for event in pygame.event.get():
        if event.type == pygame.QUIT:
            running = False

        if event.type == pygame.KEYDOWN:
            if event.key == pygame.K_LEFT:
                print("กดปุ่มลูกศรซ้าย (KEYDOWN)")
            if event.key == pygame.K_RIGHT:
                print("กดปุ่มลูกศรขวา (KEYDOWN)")
            if event.key == pygame.K_SPACE:
                print("กดปุ่ม Space (KEYDOWN)")

        if event.type == pygame.KEYUP:
            if event.key == pygame.K_SPACE:
                print("ปล่อยปุ่ม Space (KEYUP)")

    # ตรวจปุ่มที่กดค้างอยู่แบบเรียลไทม์
    keys = pygame.key.get_pressed()
    if keys[pygame.K_LEFT]:
        print("กำลังกดลูกศรซ้ายค้างไว้")
    if keys[pygame.K_RIGHT]:
        print("กำลังกดลูกศรขวาค้างไว้")

    pygame.display.flip()
    clock.tick(60)

pygame.quit()
