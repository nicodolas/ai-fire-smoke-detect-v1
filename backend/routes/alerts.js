import express from "express";
import { verifyToken } from "../middlewares/auth.js";
import admin from "../firebase/admin.js";

const router = express.Router();

router.get("/", verifyToken, async (req, res) => {
  try {
    const snapshot = await admin.firestore
      .collection("users")
      .doc(req.uid)
      .collection("alerts")
      .orderBy("timestamp", "desc")
      .get();

    const alerts = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    res.json(alerts);
  } catch (err) {
    res.status(500).send("Error fetching alerts");
  }
});

router.post("/", verifyToken, async (req, res) => {
  const { cameraId, cameraName, type, location, imageUrl } = req.body;

  try {
    // 1. Lưu alert vào Firestore
    const alertRef = await admin.firestore
      .collection("users")
      .doc(req.uid)
      .collection("alerts")
      .add({
        cameraId,
        cameraName,
        location,
        type,
        imageUrl,
        status: "visible",
        timestamp: new Date(),
      });

    // 2. Lấy FCM token của user
    const userDoc = await admin.firestore
      .collection("users")
      .doc(req.uid)
      .get();
    const fcmToken = userDoc.data()?.fcmToken;
    console.log("User FCM Token:", fcmToken);
    // 3. Nếu có token thì gửi thông báo
    if (fcmToken) {
      const message = {
        notification: {
          title: `🔥 Cảnh báo ${type === "fire" ? "cháy" : "khói"}`,
          body: `Camera ${cameraName} tại ${location} phát hiện ${type}`,
        },
        data: {
          alertId: alertRef.id,
          cameraId,
          cameraName,
          type,
          location,
          imageUrl,
        },
        token: fcmToken,
      };

      await admin.messaging.send(message);

      return res.status(200).json({
        id: alertRef.id,
        message: "Alert saved and notification sent",
      });
    } else {
      return res.status(200).json({
        id: alertRef.id,
        message: "Alert saved but no FCM token found",
      });
    }
  } catch (err) {
    console.error("❌ Error saving alert:", err);
    res.status(500).send("Error saving alert");
  }
});

// Xoá mềm 1 alert
router.patch("/:id", verifyToken, async (req, res) => {
  const alertId = req.params.id;

  try {
    const alertRef = admin.firestore
      .collection("users")
      .doc(req.uid)
      .collection("alerts")
      .doc(alertId);

    await alertRef.update({ status: "disabled" });

    res.json({ message: "Alert disabled successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).send("Error disabling alert");
  }
});

// Xoá mềm nhiều alerts
router.patch("/", verifyToken, async (req, res) => {
  const { alertIds } = req.body;

  if (!Array.isArray(alertIds) || alertIds.length === 0) {
    return res
      .status(400)
      .json({ error: "alertIds must be a non-empty array" });
  }

  try {
    const batch = admin.firestore.batch();

    const alertsRef = admin.firestore
      .collection("users")
      .doc(req.uid)
      .collection("alerts");

    alertIds.forEach((id) => {
      const docRef = alertsRef.doc(id);
      batch.update(docRef, { status: "disabled" });
    });

    await batch.commit();

    res.json({ message: `Disabled ${alertIds.length} alerts successfully` });
  } catch (err) {
    console.error(err);
    res.status(500).send("Error disabling alerts");
  }
});

export default router;
