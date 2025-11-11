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
    const db = admin.firestore;

    // 🔹 Lấy tất cả users
    const usersSnap = await db.collection("users").get();
    const matchedUsers = [];

    // 🔹 Tìm ai có cameraId này
    for (const userDoc of usersSnap.docs) {
      const camDoc = await userDoc.ref
        .collection("cameras")
        .doc(cameraId)
        .get();
      if (camDoc.exists) {
        const userData = userDoc.data();
        matchedUsers.push({
          uid: userDoc.id,
          fcmToken: userData.fcmToken || null,
        });
      }
    }

    if (matchedUsers.length === 0) {
      console.log("⚠️ Không có user nào sở hữu camera này.");
      return res
        .status(200)
        .json({ message: "Không có người dùng nào có camera này." });
    }

    // 🔹 Gửi alert cho từng user
    const alertPromises = matchedUsers.map(async (user) => {
      const alertRef = await db
        .collection("users")
        .doc(user.uid)
        .collection("alerts")
        .add({
          cameraId,
          cameraName,
          type,
          location,
          imageUrl,
          status: "visible",
          timestamp: new Date(),
        });

      // 🔹 Nếu user có FCM token thì gửi thông báo
      if (user.fcmToken) {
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
          token: user.fcmToken,
        };

        await admin.messaging().send(message);
      }

      return alertRef.id;
    });

    const results = await Promise.allSettled(alertPromises);
    const successCount = results.filter((r) => r.status === "fulfilled").length;

    console.log(
      `✅ Đã gửi alert cho ${successCount}/${matchedUsers.length} người.`
    );

    return res.status(200).json({
      message: `Gửi cảnh báo thành công.`,
      sentTo: successCount,
    });
  } catch (err) {
    console.error("❌ Lỗi khi lưu và gửi cảnh báo:", err);
    res.status(500).json({ error: "Lỗi khi lưu và gửi cảnh báo." });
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
