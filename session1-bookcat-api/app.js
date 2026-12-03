const express = require("express");
const sql = require("mssql");

const app = express();
app.use(express.json());
const PORT = 3000;

const dbConfig = {
  user: "npbookstore_user",
  password: "ihatemuthu123",
  server: "DESKTOP-41VAC2N", // or your SQL Server instance, e.g. "localhost\\SQLEXPRESS"
  database: "NPBookstore",
  options: {
    encrypt: false, // set to true if your SQL Server requires encrypted connections
    trustServerCertificate: true, // helpful for local self-signed dev certificates
  },
};

let pool;
async function getPool() {
  if (!pool) {
    pool = await sql.connect(dbConfig);
  }
  return pool;
}

app.get("/test-db", async (req, res) => {
  try {
    const db = await getPool();
    await db.request().query("SELECT 1 AS ok");
    res.json({ connected: true });
  } catch (err) {
    console.error("Database connection error:", err);
    res.status(500).json({ connected: false, error: err.message });
  }
});

// GET book by ISBN
app.get("/books/:isbn", async (req, res) => {
  const { isbn } = req.params;

  try {
    const pool = await getPool();
    const result = await pool
      .request()
      .input("isbn", sql.Char(10), isbn)
      .query("SELECT * FROM Book WHERE ISBN = @isbn");

    if (result.recordset.length === 0) {
      return res.status(404).json({ message: "Book not found" });
    }

    return res.status(200).json(result.recordset[0]);
  } catch (err) {
    console.error("Error fetching book by ISBN:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

// POST book + link author in a single transaction
// POST book + link author in a single transaction
app.post("/books", async (req, res) => {
  const { isbn, title, yearPublish, publisherId, bookCat, authorId } = req.body;

  const pool = await getPool();
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    const bookRequest = new sql.Request(transaction);
    const bookResult = await bookRequest
      .input("isbn", sql.Char(10), isbn)
      .input("title", sql.VarChar(200), title)
      .input("yearPublish", sql.Char(4), yearPublish)
      .input("publisherId", sql.Int, publisherId)
      .input("bookCat", sql.Char(2), bookCat)
      .query(`
        INSERT INTO Book (ISBN, Title, YearPublish, PublisherID, BookCat)
        OUTPUT INSERTED.*
        VALUES (@isbn, @title, @yearPublish, @publisherId, @bookCat)
      `);

    const authorRequest = new sql.Request(transaction);
    await authorRequest
      .input("isbn", sql.Char(10), isbn)
      .input("authorId", sql.Int, authorId)
      .query(`
        INSERT INTO BookAuthor (ISBN, AuthorID)
        VALUES (@isbn, @authorId)
      `);

    await transaction.commit();

    return res.status(201).json({
      message: "Book created successfully",
      book: bookResult.recordset[0],
    });
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (rollbackErr) {
      console.error("Rollback error:", rollbackErr);
    }

    console.error("Error creating book:", err);
    return res.status(500).json({ message: "Failed to create book" });
  }
});

app.get("/authors", async (req, res) => {
  try {
    const db = await getPool();
    const result = await db.request().query("SELECT * FROM dbo.Author");
    res.json(result.recordset);
  } catch (err) {
    console.error("Query error:", err);
    res.status(500).json({ error: err.message });
  }
});

app.get("/authors/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) {
      return res.status(400).json({ error: "Invalid author ID" });
    }

    const db = await getPool();
    const result = await db
      .request()
      .input("id", sql.Int, id)
      .query("SELECT * FROM dbo.Author WHERE AuthorId = @id");

    if (result.recordset.length === 0) {
      return res.status(404).json({ error: "Author not found" });
    }
    res.json(result.recordset[0]);
  } catch (err) {
    console.error("Query error:", err);
    res.status(500).json({ error: err.message });
  }
});

app.post("/authors", async (req, res) => {
  try {
    const rawId = req.body.AuthorId ?? req.body.id;
    const name = req.body.Name ?? req.body.name;
    const authorId = Number(rawId);

    if (rawId === undefined || rawId === null || Number.isNaN(authorId) || !name) {
      return res.status(400).json({ error: "id/AuthorId and name/Name are required" });
    }

    const db = await getPool();
    await db
      .request()
      .input("AuthorId", sql.Int, authorId)
      .input("Name", sql.VarChar, name)
      .query("INSERT INTO dbo.Author (AuthorId, Name) VALUES (@AuthorId, @Name)");

    res.status(201).json({ AuthorId: authorId, Name: name });
  } catch (err) {
    console.error("Insert error:", err);
    res.status(500).json({ error: err.message });
  }
});

app.put("/authors/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const name = req.body.Name ?? req.body.name;

    if (Number.isNaN(id) || !name) {
      return res.status(400).json({ error: "Valid author ID and name/Name are required" });
    }

    const db = await getPool();
    const result = await db
      .request()
      .input("id", sql.Int, id)
      .input("Name", sql.VarChar, name)
      .query("UPDATE dbo.Author SET Name = @Name WHERE AuthorId = @id");

    if (result.rowsAffected[0] === 0) {
      return res.status(404).json({ error: "Author not found" });
    }
    res.json({ AuthorId: id, Name: name });
  } catch (err) {
    console.error("Update error:", err);
    res.status(500).json({ error: err.message });
  }
});

app.delete("/authors/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) {
      return res.status(400).json({ error: "Invalid author ID" });
    }

    const db = await getPool();
    const result = await db
      .request()
      .input("id", sql.Int, id)
      .query("DELETE FROM dbo.Author WHERE AuthorId = @id");

    if (result.rowsAffected[0] === 0) {
      return res.status(404).json({ error: "Author not found" });
    }
    res.json({ deleted: true, AuthorId: id });
  } catch (err) {
    console.error("Delete error:", err);
    res.status(500).json({ error: err.message });
  }
});

// GET one copy of a book
app.get("/books/:isbn/copies/:copyNo", async (req, res) => {
  try {
    const db = await getPool();
    const result = await db
      .request()
      .input("isbn", sql.Char(10), req.params.isbn)
      .input("copyNo", sql.TinyInt, req.params.copyNo)
      .query(
        "SELECT ISBN, CopyNo, RentalRate, Status FROM BookCopy " +
          "WHERE ISBN = @isbn AND CopyNo = @copyNo"
      );

    if (result.recordset.length === 0) {
      return res.status(404).json({ error: "Not found" });
    }

    return res.status(200).json(result.recordset[0]);
  } catch (err) {
    console.error("Error fetching book copy:", err);
    return res.status(500).json({ error: "Database error" });
  }
});

// PUT: change one copy's rental rate
app.put("/books/:isbn/copies/:copyNo", async (req, res) => {
  try {
    const db = await getPool();
    const result = await db
      .request()
      .input("isbn", sql.Char(10), req.params.isbn)
      .input("copyNo", sql.TinyInt, req.params.copyNo)
      .input("rentalRate", sql.SmallMoney, req.body.rentalRate)
      .query(
        "UPDATE BookCopy SET RentalRate = @rentalRate OUTPUT INSERTED.* " +
          "WHERE ISBN = @isbn AND CopyNo = @copyNo"
      );

    if (result.rowsAffected[0] === 0) {
      return res.status(404).json({ error: "Not found" });
    }

    return res.status(200).json(result.recordset[0]);
  } catch (err) {
    console.error("Error updating rental rate:", err);
    return res.status(500).json({ error: "Database error" });
  }
});

// DELETE one copy of a book
app.delete("/books/:isbn/copies/:copyNo", async (req, res) => {
  try {
    const db = await getPool();
    const result = await db
      .request()
      .input("isbn", sql.Char(10), req.params.isbn)
      .input("copyNo", sql.TinyInt, req.params.copyNo)
      .query("DELETE FROM BookCopy WHERE ISBN = @isbn AND CopyNo = @copyNo");

    if (result.rowsAffected[0] === 0) {
      return res.status(404).json({ error: "Not found" });
    }

    return res.status(204).send();
  } catch (err) {
    console.error("Error deleting book copy:", err);
    return res.status(500).json({ error: "Database error" });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});