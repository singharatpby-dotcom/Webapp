import pygame

# บทที่ 5: การตรวจจับการชน (Collision Detection)
# ใช้ pygame.Rect กับ colliderect() และ collidepoint()

pygame.init()
screen = pygame.display.set_mode((640, 480))
pygame.display.set_caption("Pygame Event Quest - Lesson 5")
clock = pygame.time.Clock()

# สี่เหลี่ยมสองอันสำหรับทดสอบการชน
player = pygame.Rect(100, 200, 80, 80)
target = pygame.Rect(300, 220, 80, 80)

running = True
while running:
    for event in pygame.event.get():
        if event.type == pygame.QUIT:
            running = False

        if event.type == pygame.MOUSEBUTTONDOWN:
            if event.button == 1:
                # ตรวจว่าจุดที่คลิกอยู่ใน target หรือไม่
                if target.collidepoint(event.pos):
                    print("คลิกโดนเป้าหมาย! (collidepoint = True)")
                else:
                    print("คลิกพลาดเป้าหมาย (collidepoint = False)")
            if event.button == 3:
                # ลองใช้ colliderect ระหว่าง player กับ target ในเหตุการณ์คลิกขวา
                if player.colliderect(target):
                    print("player ชน target (colliderect = True)")
                else:
                    print("player ไม่ชน target (colliderect = False)")

    # ตรวจการชนระหว่างสองสี่เหลี่ยมเป็นระยะ
    print(f"colliderect = {player.colliderect(target)}")

    pygame.display.flip()
    clock.tick(60)

pygame.quit()
