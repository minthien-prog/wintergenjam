const ball = document.querySelector("button")
const hint = document.querySelector("p")
let rolls = 0
ball.focus({preventScroll:true})
ball.onclick = () => {
  rolls = (rolls + 1) % 6
  ball.style.scale = 1 + rolls / 6
  hint.textContent = rolls === 5 ? "Full size! Tap to reset" : "Rolls " + rolls + " / 5"
}
