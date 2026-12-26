import pygame

# บทที่ 4: การตรวจจับเหตุการณ์จากเมาส์
# ตรวจจับ MOUSEBUTTONDOWN, MOUSEBUTTONUP, MOUSEMOTION
# และอ่านตำแหน่งด้วย event.pos / pygame.mouse.get_pos()

pygame.init()
screen = pygame.display.set_mode((640, 480))
pygame.display.set_caption("Pygame Event Quest - Lesson 4")
clock = pygame.time.Clock()

running = True
while running:
    for event in pygame.event.get():
        if event.type == pygame.QUIT:
            running = False

        if event.type == pygame.MOUSEBUTTONDOWN:
            if event.button == 1:
                print(f"คลิกปุ่มซ้ายที่ตำแหน่ง {event.pos}")
            if event.button == 3:
                print(f"คลิกปุ่มขวาที่ตำแหน่ง {event.pos}")

        if event.type == pygame.MOUSEBUTTONUP:
            print(f"ปล่อยเมาส์ปุ่ม {event.button} ที่ตำแหน่ง {event.pos}")

        if event.type == pygame.MOUSEMOTION:
            print(f"เมาส์เคลื่อนที่ไปที่ {event.pos}")

    # อ่านตำแหน่งเมาส์ปัจจุบันแบบเรียลไทม์
    mouse_x, mouse_y = pygame.mouse.get_pos()
    print(f"ตำแหน่งเมาส์ล่าสุด: ({mouse_x}, {mouse_y})")

    pygame.display.flip()
    clock.tick(60)

pygame.quit()
