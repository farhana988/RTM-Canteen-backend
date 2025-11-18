const express = require("express");
const app = express();
const cors = require("cors");
const jwt = require("jsonwebtoken");
require("dotenv").config();
const port = process.env.PORT || 5000;

// middleware
app.use(cors());
app.use(express.json());

const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.ljf3d.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
    // await client.connect();

    const db = client.db("rtmCanteenDb");

    // ------------------ all collections ---------------------------------
    const menuCollection = db.collection("menu");
    const cartCollection = db.collection("carts");
    const userCollection = db.collection("users");
    const orderCollection = db.collection("orders");

    // ------------------ jwt related api ---------------------------------
    app.post("/jwt", async (req, res) => {
      const user = req.body;
      const token = jwt.sign(user, process.env.ACCESS_TOKEN_SECRET, {
        expiresIn: "1h",
      });
      res.send({ token });
    });

    // middlewares
    const verifyToken = (req, res, next) => {
      if (!req.headers.authorization) {
        return res.status(401).send({ message: "unauthorized access" });
      }
      const token = req.headers.authorization.split(" ")[1];
      jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, (err, decoded) => {
        if (err) {
          return res.status(401).send({ message: "unauthorized access" });
        }
        req.decoded = decoded;
        next();
      });
    };

    // verify admin
    const verifyAdmin = async (req, res, next) => {
      const email = req.decoded.email;
      const query = { email: email };
      const user = await userCollection.findOne(query);
      const isAdmin = user?.role === "admin";
      if (!isAdmin) {
        return res.status(403).send({ message: "forbidden access" });
      }
      next();
    };

    // ------------------ user apis ---------------------------------

    // add a user to db
    app.post("/users", async (req, res) => {
      const user = req.body;
      const query = { email: user.email };
      const existingUser = await userCollection.findOne(query);
      if (existingUser) {
        return res.send({ message: "user already exists", insertedId: null });
      }
      const result = await userCollection.insertOne(user);
      res.send(result);
    });

    // get all users
    app.get("/users", verifyToken, verifyAdmin, async (req, res) => {
      const result = await userCollection.find().toArray();
      res.send(result);
    });

    // get a user by email
    app.get("/users/admin/:email", verifyToken, async (req, res) => {
      const email = req.params.email;

      if (email !== req.decoded.email) {
        return res.status(403).send({ message: "forbidden access" });
      }

      const query = { email: email };
      const user = await userCollection.findOne(query);
      let admin = false;
      if (user) {
        admin = user?.role === "admin";
      }
      res.send({ admin });
    });

    // make admin
    app.patch(
      "/users/admin/:id",
      verifyToken,
      verifyAdmin,
      async (req, res) => {
        const id = req.params.id;
        const filter = { _id: new ObjectId(id) };
        const updatedDoc = {
          $set: {
            role: "admin",
          },
        };
        const result = await userCollection.updateOne(filter, updatedDoc);
        res.send(result);
      }
    );

    // ------------------ menu apis ---------------------------------

    // add items to menu
    app.post("/menu", verifyToken, verifyAdmin, async (req, res) => {
      const item = req.body;
      const result = await menuCollection.insertOne(item);
      res.send(result);
    });

    // get all menu
    app.get("/menu", async (req, res) => {
      const result = await menuCollection.find().toArray();
      res.send(result);
    });

    // get single menu
    app.get("/menu/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await menuCollection.findOne(query);
      res.send(result);
    });

    // delete menu item
    app.delete("/menu/:id", verifyToken, verifyAdmin, async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await menuCollection.deleteOne(query);
      res.send(result);
    });

    // update menu item
    app.patch("/menu/:id", verifyToken, verifyAdmin, async (req, res) => {
      const item = req.body;
      const id = req.params.id;
      const filter = { _id: new ObjectId(id) };
      const updatedDoc = {
        $set: {
          name: item.name,
          category: item.category,
          price: item.price,
          recipe: item.recipe,
          quantity: item.quantity,
          image: item.image,
        },
      };

      const result = await menuCollection.updateOne(filter, updatedDoc);
      res.send(result);
    });

    // ------------------ cart apis ---------------------------------

    // add item to cart
    app.post("/carts", async (req, res) => {
      try {
        const cartItem = req.body;
        const menuId = req.body.menuId;

        if (!menuId || !ObjectId.isValid(menuId)) {
          return res.status(400).send({ error: "Invalid menuId" });
        }

        const menuObjectId = new ObjectId(menuId);

        const menuItem = await menuCollection.findOne({ _id: menuObjectId });

        if (!menuItem) {
          return res.status(404).send({ error: "Menu item not found" });
        }

        if (menuItem.quantity <= 0) {
          return res.status(400).send({ error: "Item is out of stock" });
        }

        await menuCollection.updateOne(
          { _id: menuObjectId },
          { $inc: { quantity: -1 } }
        );

        const result = await cartCollection.insertOne(cartItem);

        res.send(result);
      } catch (error) {
        console.error(error);
        res.status(500).send({ error: "Internal Server Error" });
      }
    });

    // get all cart items
    app.get("/carts", async (req, res) => {
      const email = req.query.email;
      const query = { email: email };
      const result = await cartCollection.find(query).toArray();
      res.send(result);
    });

    // delete items from cart
    app.delete("/carts/:id", async (req, res) => {
      try {
        const cartId = req.params.id;
        if (!ObjectId.isValid(cartId)) {
          return res.status(400).send({ error: "Invalid cart ID" });
        }

        const cartObjectId = new ObjectId(cartId);

        const cartItem = await cartCollection.findOne({ _id: cartObjectId });

        if (!cartItem) {
          return res.status(404).send({ error: "Cart item not found" });
        }

        const menuId = cartItem.menuId;

        const deleteResult = await cartCollection.deleteOne({
          _id: cartObjectId,
        });

        if (menuId && ObjectId.isValid(menuId)) {
          await menuCollection.updateOne(
            { _id: new ObjectId(menuId) },
            { $inc: { quantity: 1 } }
          );
        }

        res.send(deleteResult);
      } catch (error) {
        console.error("Error deleting item:", error);
        res.status(500).send({ message: "Server error", error: error.message });
      }
    });

    // ------------------ order apis ---------------------------------
    // add order
    app.post("/orders", async (req, res) => {
      const order = req.body;
      const orderResult = await orderCollection.insertOne(order);

      const query = {
        _id: {
          $in: order.cartIds.map((id) => new ObjectId(id)),
        },
      };

      const deleteResult = await cartCollection.deleteMany(query);

      res.send({ orderResult, deleteResult });
    });

    // get order history
    app.get("/orders/:email", verifyToken, async (req, res) => {
      const query = { email: req.params.email };
      if (req.params.email !== req.decoded.email) {
        return res.status(403).send({ message: "forbidden access" });
      }
      const result = await orderCollection.find(query).toArray();
      res.send(result);
    });

    // get all orders (admin only)
    app.get("/orders", verifyToken, verifyAdmin, async (req, res) => {
      const result = await orderCollection.find().toArray();
      res.send(result);
    });

    // update order status
    app.patch(
      "/orders/:id/status",
      verifyToken,
      verifyAdmin,
      async (req, res) => {
        const id = req.params.id;
        const { status } = req.body;

        const order = await orderCollection.findOne({ _id: new ObjectId(id) });

        if (!order) return res.status(404).send({ error: "Order not found" });

        const current = order.status;

        const allowedTransitions = {
          pending: ["pending", "confirmed", "cancelled"],
          confirmed: ["confirmed", "completed"],
          completed: [],
          cancelled: [],
        };

        if (!allowedTransitions[current].includes(status)) {
          return res.status(400).send({
            error: `Invalid status transition: ${current} → ${status}`,
          });
        }

        const result = await orderCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { status } }
        );

        res.send(result);
      }
    );

    // ------------------ end ---------------------------------
    // Send a ping to confirm a successful connection
    // await client.db("admin").command({ ping: 1 });
    // console.log(
    //   "Pinged your deployment. You successfully connected to MongoDB!"
    // );
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("welcome to rtm canteen");
});

app.listen(port, () => {
  console.log(`rtm canteen on port ${port}`);
});
