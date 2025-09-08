import express from "express";
import { verifyToken } from "../middlewares/auth.js";
import admin from "../firebase/admin.js";

const router = express.Router();

router.get("/", verifyToken, async (req, res) => {
  try {
    const snapshot = await admin.firestore
      .collection("cameras")
      .where("uid", "==", req.uid)
      .get();

    const cameras = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    res.json(cameras);
  } catch (err) {
    res.status(500).send("Error fetching cameras");
  }
});

router.post("/", verifyToken, async (req, res) => {
  const { name, streamUrl, location } = req.body;
  try {
    const cameraRef = await admin.firestore.collection("cameras").add({
      uid: req.uid,
      name,
      streamUrl,
      location,
      createdAt: new Date(),
    });
    res.json({ id: cameraRef.id });
  } catch (err) {
    res.status(500).send("Error saving camera");
  }
});

export default router;
