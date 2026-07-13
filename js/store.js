// Thin wrapper around Firestore -- the only file that talks to the database.
// Everything else works with plain item/person objects and callbacks.

const Store = (() => {
  let db = null;
  let unsubItems = null;
  let unsubPeople = null;

  function init() {
    firebase.initializeApp(firebaseConfig);
    db = firebase.firestore();
  }

  // ---------- items ----------

  function subscribeItems(onChange, onError) {
    if (unsubItems) unsubItems();
    unsubItems = db.collection("items").onSnapshot(
      (snapshot) => {
        const items = [];
        snapshot.forEach((doc) => items.push({ id: doc.id, ...doc.data() }));
        onChange(items);
      },
      (err) => onError(err)
    );
  }

  function addItem(item) {
    return db.collection("items").add(item);
  }

  function updateItem(id, patch) {
    return db.collection("items").doc(id).update(patch);
  }

  function deleteItem(id) {
    return db.collection("items").doc(id).delete();
  }

  // Toggle whether a specific attendee has settled up their share of one item.
  function setItemSettled(itemId, personId, settled) {
    return db
      .collection("items")
      .doc(itemId)
      .update({ [`settled.${personId}`]: settled });
  }

  // ---------- people ----------

  function subscribePeople(onChange, onError) {
    if (unsubPeople) unsubPeople();
    unsubPeople = db.collection("people").onSnapshot(
      (snapshot) => {
        const people = [];
        snapshot.forEach((doc) => people.push({ id: doc.id, ...doc.data() }));
        people.sort((a, b) => a.name.localeCompare(b.name));
        onChange(people);
      },
      (err) => onError(err)
    );
  }

  function addPerson(person) {
    return db.collection("people").add(person);
  }

  function deletePerson(id) {
    return db.collection("people").doc(id).delete();
  }

  return {
    init,
    subscribeItems,
    addItem,
    updateItem,
    deleteItem,
    setItemSettled,
    subscribePeople,
    addPerson,
    deletePerson,
  };
})();
