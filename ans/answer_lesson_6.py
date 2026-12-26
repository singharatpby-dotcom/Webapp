import pygame

# บทที่ 6: การประยุกต์ใช้ตรรกะเหตุการณ์และการแก้บั๊ก
# รวม QUIT + KEYDOWN กับ state = "PLAYING" / "PAUSE"
# กด K_ESCAPE เพื่อพัก/เล่นต่อ, กด K_SPACE เพิ่ม score เฉพาะตอน PLAYING

pygame.init()
screen = pygame.display.set_mode((640, 480))
pygame.display.set_caption("Pygame Event Quest - Lesson 6")
clock = pygame.time.Clock()

state = "PLAYING"
score = 0

running = True
while running:
    for event in pygame.event.get():
        # Debug: ดูเหตุการณ์ที่เข้ามาในคิว
        print(event)

        if event.type == pygame.QUIT:
            running = False

        if event.type == pygame.KEYDOWN:
            if event.key == pygame.K_ESCAPE:
                if state == "PLAYING":
                    state = "PAUSE"
                    print("พักเกม (PAUSE)")
                else:
                    state = "PLAYING"
                    print("เล่นต่อ (PLAYING)")

            if event.key == pygame.K_SPACE and state == "PLAYING":
                score = score + 1
                print(f"ได้คะแนน! score = {score}")

    pygame.display.flip()
    clock.tick(60)

pygame.quit()
