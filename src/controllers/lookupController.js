const prisma = require("../config/prisma");

exports.create = (model) => async (req, res) => {
  try {

    const result = await prisma[model].create({
      data: req.body
    });

    res.status(201).json(result);

  } catch (error) {
    res.status(500).json({ error: error.message });
  }

};


exports.getAll = (model) => async (req, res) => {

  try {

    const result = await prisma[model].findMany({
      orderBy: { createdAt: "desc" }
    });

    res.json(result);

  } catch (error) {
    res.status(500).json({ error: error.message });
  }

};


exports.getById = (model, idField) => async (req, res) => {

  try {

    const id = Number(req.params.id);

    const result = await prisma[model].findUnique({
      where: {
        [idField]: id
      }
    });

    if (!result) {
      return res.status(404).json({ message: "Record not found" });
    }

    res.json(result);

  } catch (error) {
    res.status(500).json({ error: error.message });
  }

};


exports.update = (model, idField) => async (req, res) => {

  try {

    const id = Number(req.params.id);

    const result = await prisma[model].update({
      where: {
        [idField]: id
      },
      data: req.body
    });

    res.json(result);

  } catch (error) {
    res.status(500).json({ error: error.message });
  }

};


exports.remove = (model, idField) => async (req, res) => {

  try {

    const id = Number(req.params.id);

    await prisma[model].delete({
      where: {
        [idField]: id
      }
    });

    res.json({
      message: "Deleted successfully"
    });

  } catch (error) {
    res.status(500).json({ error: error.message });
  }

};