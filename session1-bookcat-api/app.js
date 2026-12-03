const express = require("express");
const sql = require("mssql");
const Joi = require("joi");

const app = express();
app.use(express.json());

const PORT = 3000;

const copySchema = Joi.object({
  isbn: Joi.string().length(10).required(),
  copyNo: Joi.number().integer().min(1).required(),
});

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

// --- Lab 4: Basic & Sample Routes ---
app.get("/", (req, res) => {
  res.send("Hello from bookcat-api!");
});

const categories = [
  { id: 1, name: "Fiction" },
  { id: 2, name: "Science" },
  { id: 3, name: "History" },
];

app.get("/categories", (req, res) => {
  res.json(categories);
});

app.get("/about", (req, res) => {
  res.send("hi i'm bertren");
});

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

// --- Lab 5: Authors CRUD ---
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

// --- Lab 6 & Lab 10: Books Routes (Search by optional ?title=) ---
app.get("/books", async (req, res) => {
  const { title } = req.query;
  let connection;
  try {
    connection = await sql.connect(dbConfig);
    const request = connection.request();
    let query = "SELECT ISBN, Title, YearPublish, PublisherID, BookCat FROM Book";
    if (title) {
      query += " WHERE Title LIKE '%' + @title + '%'";
      request.input("title", sql.VarChar(200), title);
    }
    const result = await request.query(query);
    res.status(200).json(result.recordset);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  } finally {
    if (connection) await connection.close();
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

// --- Lab 7: BookCopy Routes ---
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

// --- Lab 8 & 9: Rent & Return Helpers and Routes (with Joi validation) ---
async function checkAvailable(isbn, copyNo) {
  let connection;
  try {
    connection = await sql.connect(dbConfig);
    const result = await connection.request()
      .input("isbn", sql.Char(10), isbn)
      .input("copyNo", sql.TinyInt, copyNo)
      .query("SELECT Status FROM BookCopy WHERE ISBN = @isbn AND CopyNo = @copyNo");
    if (result.recordset.length === 0) return null;
    return result.recordset[0].Status === "D";
  } finally {
    if (connection) await connection.close();
  }
}

async function markRented(isbn, copyNo) {
  let connection;
  try {
    connection = await sql.connect(dbConfig);
    await connection.request()
      .input("isbn", sql.Char(10), isbn)
      .input("copyNo", sql.TinyInt, copyNo)
      .query("UPDATE BookCopy SET Status = 'M' WHERE ISBN = @isbn AND CopyNo = @copyNo");
  } finally {
    if (connection) await connection.close();
  }
}

app.put("/books/:isbn/copies/:copyNo/rent", async (req, res) => {
  const { error, value } = copySchema.validate(req.params);
  if (error) return res.status(400).json({ error: error.details[0].message });
  const isbn = value.isbn;
  const copyNo = value.copyNo;
  try {
    const available = await checkAvailable(isbn, copyNo);
    if (available === null) return res.status(404).json({ error: "Not found" });
    if (available === false) return res.status(409).json({ error: "Copy is already rented" });
    await markRented(isbn, copyNo);
    res.status(200).json({ ISBN: isbn, copyNo: copyNo, Status: "M" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

async function markReturned(isbn, copyNo) {
  let connection;
  try {
    connection = await sql.connect(dbConfig);
    await connection.request()
      .input("isbn", sql.Char(10), isbn)
      .input("copyNo", sql.TinyInt, copyNo)
      .query("UPDATE BookCopy SET Status = 'D' WHERE ISBN = @isbn AND CopyNo = @copyNo");
  } finally {
    if (connection) await connection.close();
  }
}

app.put("/books/:isbn/copies/:copyNo/return", async (req, res) => {
  const { error, value } = copySchema.validate(req.params);
  if (error) return res.status(400).json({ error: error.details[0].message });
  try {
    const available = await checkAvailable(value.isbn, value.copyNo);
    if (available === null) return res.status(404).json({ error: "Not found" });
    if (available === true) return res.status(409).json({ error: "Copy is not rented" });
    await markReturned(value.isbn, value.copyNo);
    res.status(200).json({ ISBN: value.isbn, copyNo: value.copyNo, Status: "D" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});