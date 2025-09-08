import express from "express";
import { verifyToken } from "../middlewares/auth.js";
import admin from "../firebase/admin.js";

const router = express.Router();

router.get("/", verifyToken, async (req, res) => {
  try {
    const snapshot = await admin.firestore
      .collection("alerts")
      .where("uid", "==", req.uid)
      .orderBy("timestamp", "desc")
      .get();

    const alerts = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    res.json(alerts);
  } catch (err) {
    res.status(500).send("Error fetching alerts");
  }
});

router.post("/", verifyToken, async (req, res) => {
  const { cameraId, confidence, imageUrl } = req.body;
  try {
    const alertRef = await admin.firestore.collection("alerts").add({
      uid: req.uid,
      cameraId,
      confidence,
      imageUrl,
      timestamp: new Date(),
    });
    res.json({ id: alertRef.id });
  } catch (err) {
    res.status(500).send("Error saving alert");
  }
});

export default router;
