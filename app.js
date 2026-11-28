const products = [
  {id:1,name:"Fresh Milk",category:"Dairy",unit:"500 ml · demo listing",price:40,tag:"DAILY ESSENTIAL",image:"https://images.unsplash.com/photo-1563636619-e9143da7973b?auto=format&fit=crop&w=700&q=80"},
  {id:2,name:"Fresh Curd",category:"Dairy",unit:"400 g · demo listing",price:35,tag:"DAIRY",image:"https://images.unsplash.com/photo-1571212515416-fef01fc43637?auto=format&fit=crop&w=700&q=80"},
  {id:3,name:"Paneer",category:"Dairy",unit:"200 g · demo listing",price:85,tag:"DAIRY",image:"https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=700&q=80"},
  {id:4,name:"Butter",category:"Dairy",unit:"100 g · demo listing",price:55,tag:"DAIRY",image:"https://images.unsplash.com/photo-1589985270826-4b7bb135bc9d?auto=format&fit=crop&w=700&q=80"},
  {id:5,name:"Bread",category:"Breakfast",unit:"1 loaf · demo listing",price:35,tag:"BREAKFAST",image:"https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=700&q=80"},
  {id:6,name:"Eggs",category:"Breakfast",unit:"6 pieces · demo listing",price:48,tag:"BREAKFAST",image:"https://images.unsplash.com/photo-1506976785307-8732e854ad03?auto=format&fit=crop&w=700&q=80"},
  {id:7,name:"Seasonal Fruits",category:"Fresh",unit:"Approx. 500 g · demo listing",price:60,tag:"FRESH PICK",image:"https://images.unsplash.com/photo-1610832958506-aa56368176cf?auto=format&fit=crop&w=700&q=80"},
  {id:8,name:"Oats",category:"Breakfast",unit:"500 g · demo listing",price:95,tag:"BREAKFAST",image:"https://images.unsplash.com/photo-1517673132405-a56a62b18caf?auto=format&fit=crop&w=700&q=80"}
];
let activeCategory="All", cart={};
const grid=document.getElementById("productGrid"), empty=document.getElementById("emptyState");
const money=n=>"₹"+n.toLocaleString("en-IN");
function renderProducts(){
 const term=document.getElementById("searchInput").value.trim().toLowerCase();
 const shown=products.filter(p=>(activeCategory==="All"||p.category===activeCategory)&&(p.name.toLowerCase().includes(term)||p.category.toLowerCase().includes(term)));
 grid.innerHTML=shown.map(p=>`<article class="product-card"><div class="product-image"><img src="${p.image}" alt="${p.name}" loading="lazy"><span class="product-tag">${p.tag}</span></div><div class="product-info"><h3>${p.name}</h3><p>${p.unit}</p><div class="product-bottom"><span class="price">${money(p.price)} <small>/ item</small></span><button class="add-btn" data-add="${p.id}" aria-label="Add ${p.name} to cart">+</button></div></div></article>`).join("");
 empty.hidden=shown.length!==0;
}
function renderCart(){
 const entries=Object.entries(cart).filter(([,q])=>q>0);
 document.getElementById("cartCount").textContent=entries.reduce((s,[,q])=>s+q,0);
 document.getElementById("cartItems").innerHTML=entries.length?entries.map(([id,q])=>{const p=products.find(x=>x.id===Number(id));return `<div class="cart-row"><div><strong>${p.name}</strong><small>${money(p.price)} each</small></div><div class="qty"><button data-qty="${id}" data-delta="-1" aria-label="Decrease ${p.name}">−</button><b>${q}</b><button data-qty="${id}" data-delta="1" aria-label="Increase ${p.name}">+</button></div></div>`}).join(""):'<div class="cart-empty">Your cart is waiting for a few favourites.</div>';
 const total=entries.reduce((s,[id,q])=>s+products.find(p=>p.id===Number(id)).price*q,0);
 document.getElementById("subtotal").textContent=money(total);
}
grid.addEventListener("click",e=>{const b=e.target.closest("[data-add]");if(!b)return;const id=b.dataset.add;cart[id]=(cart[id]||0)+1;renderCart();b.textContent="✓";setTimeout(()=>b.textContent="+",650)});
document.getElementById("cartItems").addEventListener("click",e=>{const b=e.target.closest("[data-qty]");if(!b)return;const id=b.dataset.qty;cart[id]=(cart[id]||0)+Number(b.dataset.delta);if(cart[id]<=0)delete cart[id];renderCart()});
document.getElementById("filters").addEventListener("click",e=>{const b=e.target.closest("[data-category]");if(!b)return;activeCategory=b.dataset.category;document.querySelectorAll(".filter").forEach(x=>x.classList.toggle("active",x===b));renderProducts()});
document.getElementById("searchInput").addEventListener("input",renderProducts);
const drawer=document.getElementById("cartDrawer"),overlay=document.getElementById("overlay");
function openCart(){drawer.classList.add("open");overlay.classList.add("open");drawer.setAttribute("aria-hidden","false")}
function closeCart(){drawer.classList.remove("open");overlay.classList.remove("open");drawer.setAttribute("aria-hidden","true")}
document.getElementById("cartOpen").addEventListener("click",openCart);document.getElementById("cartClose").addEventListener("click",closeCart);overlay.addEventListener("click",closeCart);
const modal=document.getElementById("noticeModal");
function openModal(){modal.classList.add("open")}function closeModal(){modal.classList.remove("open")}
document.getElementById("checkoutBtn").addEventListener("click",openModal);document.getElementById("modalClose").addEventListener("click",closeModal);document.getElementById("modalOkay").addEventListener("click",closeModal);
document.addEventListener("keydown",e=>{if(e.key==="Escape"){closeCart();closeModal()}});
document.getElementById("year").textContent=new Date().getFullYear();
renderProducts();renderCart();
