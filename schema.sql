CREATE TABLE Users (
    id SERIAL PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(160) NOT NULL UNIQUE,
    role VARCHAR(20) NOT NULL DEFAULT 'student',
    password_hash VARCHAR(200),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE Rooms (
    id SERIAL PRIMARY KEY,
    title VARCHAR(160) NOT NULL,
    description TEXT DEFAULT '',
    subject VARCHAR(120) DEFAULT '',
    invite_code VARCHAR(16) NOT NULL UNIQUE,
    owner_id INT NOT NULL REFERENCES Users(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE RoomMembers (
    id SERIAL PRIMARY KEY,
    room_id INT NOT NULL REFERENCES Rooms(id) ON DELETE CASCADE,
    user_id INT NOT NULL REFERENCES Users(id) ON DELETE CASCADE,
    role VARCHAR(20) NOT NULL DEFAULT 'student',
    joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (room_id, user_id)
);

CREATE TABLE Topics (
    id SERIAL PRIMARY KEY,
    room_id INT NOT NULL REFERENCES Rooms(id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL,
    description TEXT DEFAULT '',
    position INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE Materials (
    id SERIAL PRIMARY KEY,
    topic_id INT NOT NULL REFERENCES Topics(id) ON DELETE CASCADE,
    author_id INT NOT NULL REFERENCES Users(id),
    title VARCHAR(200) NOT NULL,
    content TEXT DEFAULT '',
    file_path VARCHAR(500),
    file_type VARCHAR(20),
    file_size INT,
    is_verified BOOLEAN DEFAULT FALSE,
    verified_by INT REFERENCES Users(id),
    verified_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE Flashcards (
    id SERIAL PRIMARY KEY,
    topic_id INT NOT NULL REFERENCES Topics(id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    created_by INT REFERENCES Users(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE UserProgress (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES Users(id) ON DELETE CASCADE,
    topic_id INT NOT NULL REFERENCES Topics(id) ON DELETE CASCADE,
    is_completed BOOLEAN DEFAULT FALSE,
    completed_at TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, topic_id)
);

CREATE TABLE Comments (
    id SERIAL PRIMARY KEY,
    material_id INT NOT NULL REFERENCES Materials(id) ON DELETE CASCADE,
    topic_id INT NOT NULL REFERENCES Topics(id) ON DELETE CASCADE,
    author_id INT NOT NULL REFERENCES Users(id) ON DELETE CASCADE,
    parent_id INT REFERENCES Comments(id),
    body TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
