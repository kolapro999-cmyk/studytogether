-- ============================================================================
--  StudyTogether — «Платформа для совместного изучения»
--  Скрипт создания схемы для PostgreSQL.
--  Локальная версия приложения использует SQLite, но имена таблиц, полей
--  и связей полностью совпадают с этой схемой.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Users — пользователи платформы
-- ---------------------------------------------------------------------------
CREATE TABLE Users (
    id            BIGSERIAL     PRIMARY KEY,
    full_name     VARCHAR(120)  NOT NULL,
    email         VARCHAR(160)  NOT NULL UNIQUE,
    role          VARCHAR(20)   NOT NULL DEFAULT 'student'
                  CHECK (role IN ('student', 'moderator')),
    password_hash VARCHAR(200)  NULL,          -- пароль только у администратора (PBKDF2-SHA256)
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 2. Rooms — учебные комнаты
-- ---------------------------------------------------------------------------
CREATE TABLE Rooms (
    id            BIGSERIAL     PRIMARY KEY,
    title         VARCHAR(160)  NOT NULL,
    description   TEXT          NOT NULL DEFAULT '',
    subject       VARCHAR(120)  NOT NULL DEFAULT '',
    invite_code   VARCHAR(16)   NOT NULL UNIQUE,
    owner_id      BIGINT        NOT NULL REFERENCES Users (id) ON DELETE RESTRICT,
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_rooms_owner ON Rooms (owner_id);

-- ---------------------------------------------------------------------------
-- 3. RoomMembers — участники комнат и их роли
-- ---------------------------------------------------------------------------
CREATE TABLE RoomMembers (
    id            BIGSERIAL     PRIMARY KEY,
    room_id       BIGINT        NOT NULL REFERENCES Rooms (id) ON DELETE CASCADE,
    user_id       BIGINT        NOT NULL REFERENCES Users (id) ON DELETE CASCADE,
    role          VARCHAR(20)   NOT NULL DEFAULT 'student'
                  CHECK (role IN ('student', 'moderator')),
    joined_at     TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_room_member UNIQUE (room_id, user_id)
);

CREATE INDEX idx_room_members_user ON RoomMembers (user_id);

-- ---------------------------------------------------------------------------
-- 4. Topics — темы дисциплины внутри комнаты
-- ---------------------------------------------------------------------------
CREATE TABLE Topics (
    id            BIGSERIAL     PRIMARY KEY,
    room_id       BIGINT        NOT NULL REFERENCES Rooms (id) ON DELETE CASCADE,
    title         VARCHAR(160)  NOT NULL,
    description   TEXT          NOT NULL DEFAULT '',
    position      INTEGER       NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_topics_room ON Topics (room_id, position);

-- ---------------------------------------------------------------------------
-- 5. Materials — конспекты
-- ---------------------------------------------------------------------------
CREATE TABLE Materials (
    id                BIGSERIAL     PRIMARY KEY,
    topic_id          BIGINT        NOT NULL REFERENCES Topics (id) ON DELETE CASCADE,
    author_id         BIGINT        NOT NULL REFERENCES Users (id) ON DELETE RESTRICT,
    title             VARCHAR(200)  NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
    content           TEXT          NOT NULL DEFAULT '',
    file_path         VARCHAR(500)  NULL,
    file_type         VARCHAR(20)   NULL
                      CHECK (file_type IS NULL OR file_type IN ('pdf', 'docx', 'png', 'jpg')),
    file_size         BIGINT        NULL CHECK (file_size IS NULL OR file_size <= 26214400),
    is_verified       BOOLEAN       NOT NULL DEFAULT FALSE,
    verified_by       BIGINT        NULL REFERENCES Users (id) ON DELETE SET NULL,
    verified_at       TIMESTAMPTZ   NULL,
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_materials_topic ON Materials (topic_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 6. Flashcards — карточки самопроверки
-- ---------------------------------------------------------------------------
CREATE TABLE Flashcards (
    id            BIGSERIAL     PRIMARY KEY,
    topic_id      BIGINT        NOT NULL REFERENCES Topics (id) ON DELETE CASCADE,
    question      TEXT          NOT NULL,
    answer        TEXT          NOT NULL,
    created_by    BIGINT        NULL REFERENCES Users (id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_flashcards_topic ON Flashcards (topic_id);

-- ---------------------------------------------------------------------------
-- 7. UserProgress — отметки «Тема изучена»
-- ---------------------------------------------------------------------------
CREATE TABLE UserProgress (
    id            BIGSERIAL     PRIMARY KEY,
    user_id       BIGINT        NOT NULL REFERENCES Users (id) ON DELETE CASCADE,
    topic_id      BIGINT        NOT NULL REFERENCES Topics (id) ON DELETE CASCADE,
    is_completed  BOOLEAN       NOT NULL DEFAULT FALSE,
    completed_at  TIMESTAMPTZ   NULL,
    updated_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_topic UNIQUE (user_id, topic_id)
);

CREATE INDEX idx_user_progress_topic ON UserProgress (topic_id);

-- ---------------------------------------------------------------------------
-- 8. Comments — комментарии к конспектам
-- ---------------------------------------------------------------------------
CREATE TABLE Comments (
    id            BIGSERIAL     PRIMARY KEY,
    material_id   BIGINT        NOT NULL REFERENCES Materials (id) ON DELETE CASCADE,
    topic_id      BIGINT        NOT NULL REFERENCES Topics (id) ON DELETE CASCADE,
    author_id     BIGINT        NOT NULL REFERENCES Users (id) ON DELETE CASCADE,
    parent_id     BIGINT        NULL REFERENCES Comments (id) ON DELETE CASCADE,
    body          TEXT          NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_comments_topic ON Comments (topic_id, created_at);
CREATE INDEX idx_comments_material ON Comments (material_id, created_at);

COMMIT;
